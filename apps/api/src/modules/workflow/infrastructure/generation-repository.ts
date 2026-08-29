import type { ProviderRef } from '@vyra/contracts';
import type { PoolClient } from '@vyra/database';
import type {
  AssetIngestionRecord,
  BriefingRecord,
  GenerationAttemptRecord,
  GenerationRepository,
  QaRecordRow,
  RenderJobRecord,
  ScriptRecord,
} from '../domain/ports';

/**
 * `briefing`, `script`, `generation_attempt`, `render_job`, `asset_ingestion`,
 * `media_asset`, `qa_record` — every table T02-T14's effects touch besides
 * `content_item` itself (`content-item-repository.ts` owns that one alone).
 */
export class PgGenerationRepository implements GenerationRepository {
  constructor(private readonly client: PoolClient) {}

  // ── briefing (T02/T03) ─────────────────────────────────────────────────

  async insertBriefing(record: {
    id: string;
    tenantId: string;
    requestId: string;
    body: string;
  }): Promise<BriefingRecord> {
    const result = await this.client.query<{ id: string; request_id: string; body: string }>(
      `INSERT INTO briefing (id, tenant_id, request_id, body) VALUES ($1, $2, $3, $4)
       RETURNING id, request_id, body`,
      [record.id, record.tenantId, record.requestId, record.body],
    );
    const row = result.rows[0]!;
    return { id: row.id, requestId: row.request_id, body: row.body };
  }

  async findBriefing(tenantId: string, id: string): Promise<BriefingRecord | null> {
    const result = await this.client.query<{ id: string; request_id: string; body: string }>(
      'SELECT id, request_id, body FROM briefing WHERE tenant_id = $1 AND id = $2',
      [tenantId, id],
    );
    const row = result.rows[0];
    return row ? { id: row.id, requestId: row.request_id, body: row.body } : null;
  }

  // ── script (T04/T06/T07) ───────────────────────────────────────────────

  async insertScript(record: {
    id: string;
    tenantId: string;
    contentItemId: string;
    versionNumber: number;
    body: string;
    wordCount: number;
    estimatedDurationSeconds: number;
  }): Promise<ScriptRecord> {
    const result = await this.client.query<ScriptRow>(
      `INSERT INTO script (id, tenant_id, content_item_id, version_number, body, word_count, estimated_duration_seconds)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING ${SCRIPT_COLUMNS}`,
      [
        record.id, record.tenantId, record.contentItemId, record.versionNumber,
        record.body, record.wordCount, record.estimatedDurationSeconds,
      ],
    );
    return toScript(result.rows[0]!);
  }

  async findScript(tenantId: string, id: string): Promise<ScriptRecord | null> {
    const result = await this.client.query<ScriptRow>(
      `SELECT ${SCRIPT_COLUMNS} FROM script WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id],
    );
    return result.rows[0] ? toScript(result.rows[0]) : null;
  }

  async findCurrentScript(tenantId: string, contentItemId: string): Promise<ScriptRecord | null> {
    const result = await this.client.query<ScriptRow>(
      `SELECT ${SCRIPT_COLUMNS} FROM script
       WHERE tenant_id = $1 AND content_item_id = $2 AND status = 'current'
       ORDER BY version_number DESC LIMIT 1`,
      [tenantId, contentItemId],
    );
    return result.rows[0] ? toScript(result.rows[0]) : null;
  }

  async countScriptVersions(tenantId: string, contentItemId: string): Promise<number> {
    const result = await this.client.query<{ count: string }>(
      'SELECT COUNT(*) AS count FROM script WHERE tenant_id = $1 AND content_item_id = $2',
      [tenantId, contentItemId],
    );
    return Number(result.rows[0]!.count);
  }

  async supersedeScript(tenantId: string, id: string, status: 'superseded' | 'rejected', reason?: string): Promise<void> {
    await this.client.query('UPDATE script SET status = $3, rejection_reason = $4 WHERE tenant_id = $1 AND id = $2', [
      tenantId, id, status, reason ?? null,
    ]);
  }

  // ── generation_attempt (T08-T12) ──────────────────────────────────────

  async insertGenerationAttempt(record: {
    id: string;
    tenantId: string;
    contentItemId: string;
    attemptNumber: number;
    kind: 'voice' | 'video';
    idempotencyKey: string;
    scriptVersionId?: string | null;
  }): Promise<GenerationAttemptRecord> {
    const result = await this.client.query<AttemptRow>(
      `INSERT INTO generation_attempt (id, tenant_id, content_item_id, attempt_number, kind, idempotency_key, script_version_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING ${ATTEMPT_COLUMNS}`,
      [
        record.id, record.tenantId, record.contentItemId, record.attemptNumber, record.kind, record.idempotencyKey,
        record.scriptVersionId ?? null,
      ],
    );
    return toAttempt(result.rows[0]!);
  }

  async findGenerationAttempt(tenantId: string, id: string): Promise<GenerationAttemptRecord | null> {
    const result = await this.client.query<AttemptRow>(
      `SELECT ${ATTEMPT_COLUMNS} FROM generation_attempt WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id],
    );
    return result.rows[0] ? toAttempt(result.rows[0]) : null;
  }

  async findGenerationAttemptByIdempotencyKey(
    tenantId: string,
    idempotencyKey: string,
  ): Promise<GenerationAttemptRecord | null> {
    const result = await this.client.query<AttemptRow>(
      `SELECT ${ATTEMPT_COLUMNS} FROM generation_attempt WHERE tenant_id = $1 AND idempotency_key = $2`,
      [tenantId, idempotencyKey],
    );
    return result.rows[0] ? toAttempt(result.rows[0]) : null;
  }

  async countGenerationAttempts(tenantId: string, contentItemId: string, kind: 'voice' | 'video'): Promise<number> {
    const result = await this.client.query<{ count: string }>(
      'SELECT COUNT(*) AS count FROM generation_attempt WHERE tenant_id = $1 AND content_item_id = $2 AND kind = $3',
      [tenantId, contentItemId, kind],
    );
    return Number(result.rows[0]!.count);
  }

  async markGenerationAttemptSubmitted(tenantId: string, id: string, providerJobId: string): Promise<void> {
    await this.client.query(
      `UPDATE generation_attempt SET status = 'submitted', provider_job_id = $3 WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, providerJobId],
    );
  }

  async markGenerationAttemptCompleted(
    tenantId: string,
    id: string,
    fields: { producedDurationSeconds: number; providerAssetRef: string | null },
  ): Promise<GenerationAttemptRecord> {
    const result = await this.client.query<AttemptRow>(
      `UPDATE generation_attempt SET
         status = 'completed', completed_at = now(),
         produced_duration_seconds = $3, provider_asset_ref = COALESCE($4, provider_asset_ref)
       WHERE tenant_id = $1 AND id = $2
       RETURNING ${ATTEMPT_COLUMNS}`,
      [tenantId, id, fields.producedDurationSeconds, fields.providerAssetRef],
    );
    return toAttempt(result.rows[0]!);
  }

  async markGenerationAttemptFailed(tenantId: string, id: string, failureClass: string): Promise<void> {
    await this.client.query(
      `UPDATE generation_attempt SET status = 'failed', completed_at = now(), failure_class = $3
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, failureClass],
    );
  }

  // ── render_job (T10) ──────────────────────────────────────────────────

  async insertRenderJob(record: {
    id: string;
    tenantId: string;
    attemptId: string;
    providerRef: ProviderRef;
    engine: string;
  }): Promise<RenderJobRecord> {
    const result = await this.client.query<{ id: string; attempt_id: string; provider_ref: ProviderRef; engine: string }>(
      `INSERT INTO render_job (id, tenant_id, attempt_id, provider_ref, engine)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, attempt_id, provider_ref, engine`,
      [record.id, record.tenantId, record.attemptId, JSON.stringify(record.providerRef), record.engine],
    );
    const row = result.rows[0]!;
    return { id: row.id, attemptId: row.attempt_id, providerRef: row.provider_ref, engine: row.engine };
  }

  // ── asset_ingestion (T11a-c) ───────────────────────────────────────────

  async insertAssetIngestion(record: {
    id: string;
    tenantId: string;
    attemptId: string;
    providerAssetRef: string;
  }): Promise<AssetIngestionRecord> {
    const result = await this.client.query<IngestionRow>(
      `INSERT INTO asset_ingestion (id, tenant_id, attempt_id, provider_asset_ref)
       VALUES ($1, $2, $3, $4)
       RETURNING ${INGESTION_COLUMNS}`,
      [record.id, record.tenantId, record.attemptId, record.providerAssetRef],
    );
    return toIngestion(result.rows[0]!);
  }

  async findAssetIngestionByAttempt(tenantId: string, attemptId: string): Promise<AssetIngestionRecord | null> {
    const result = await this.client.query<IngestionRow>(
      `SELECT ${INGESTION_COLUMNS} FROM asset_ingestion WHERE tenant_id = $1 AND attempt_id = $2`,
      [tenantId, attemptId],
    );
    return result.rows[0] ? toIngestion(result.rows[0]) : null;
  }

  async markAssetIngestionSucceeded(tenantId: string, id: string, mediaAssetId: string): Promise<void> {
    await this.client.query(
      `UPDATE asset_ingestion SET state = 'succeeded', media_asset_id = $3, updated_at = now()
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, mediaAssetId],
    );
  }

  async markAssetIngestionFailed(tenantId: string, id: string, error: string): Promise<void> {
    await this.client.query(
      `UPDATE asset_ingestion SET state = 'failed', last_error = $3, updated_at = now()
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, error],
    );
  }

  async incrementAssetIngestionAttempts(tenantId: string, id: string): Promise<AssetIngestionRecord> {
    const result = await this.client.query<IngestionRow>(
      `UPDATE asset_ingestion SET state = 'retrying', attempts = attempts + 1, updated_at = now()
       WHERE tenant_id = $1 AND id = $2
       RETURNING ${INGESTION_COLUMNS}`,
      [tenantId, id],
    );
    return toIngestion(result.rows[0]!);
  }

  // ── media_asset ────────────────────────────────────────────────────────

  async insertMediaAsset(record: {
    id: string;
    tenantId: string;
    kind: 'audio' | 'video' | 'thumbnail';
    s3Key: string;
    bytes: number;
    checksum: string;
    durationSeconds: number | null;
  }): Promise<{ id: string }> {
    const result = await this.client.query<{ id: string }>(
      `INSERT INTO media_asset (id, tenant_id, kind, s3_key, bytes, checksum, duration_seconds)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [record.id, record.tenantId, record.kind, record.s3Key, record.bytes, record.checksum, record.durationSeconds],
    );
    return { id: result.rows[0]!.id };
  }

  // ── qa_record (T13/T14) ───────────────────────────────────────────────

  async insertQaRecord(record: {
    id: string;
    tenantId: string;
    contentItemId: string;
    attemptId: string;
    reviewerId: string;
    verdict: 'pass' | 'fail';
    findings: Record<string, unknown>;
  }): Promise<QaRecordRow> {
    const result = await this.client.query<QaRow>(
      `INSERT INTO qa_record (id, tenant_id, content_item_id, attempt_id, reviewer_id, verdict, findings)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
       RETURNING id, content_item_id, attempt_id, reviewer_id, verdict`,
      [
        record.id, record.tenantId, record.contentItemId, record.attemptId,
        record.reviewerId, record.verdict, JSON.stringify(record.findings),
      ],
    );
    return toQa(result.rows[0]!);
  }

  async findQaRecordByAttempt(tenantId: string, attemptId: string): Promise<QaRecordRow | null> {
    const result = await this.client.query<QaRow>(
      `SELECT id, content_item_id, attempt_id, reviewer_id, verdict
       FROM qa_record WHERE tenant_id = $1 AND attempt_id = $2`,
      [tenantId, attemptId],
    );
    return result.rows[0] ? toQa(result.rows[0]) : null;
  }
}

// ── row mapping ──────────────────────────────────────────────────────────

interface ScriptRow {
  id: string;
  content_item_id: string;
  version_number: number;
  body: string;
  word_count: number;
  estimated_duration_seconds: number;
  status: 'current' | 'superseded' | 'rejected';
}
const SCRIPT_COLUMNS = 'id, content_item_id, version_number, body, word_count, estimated_duration_seconds, status';
const toScript = (r: ScriptRow): ScriptRecord => ({
  id: r.id,
  contentItemId: r.content_item_id,
  versionNumber: r.version_number,
  body: r.body,
  wordCount: r.word_count,
  estimatedDurationSeconds: r.estimated_duration_seconds,
  status: r.status,
});

interface AttemptRow {
  id: string;
  tenant_id: string;
  content_item_id: string;
  attempt_number: number;
  kind: 'voice' | 'video';
  status: 'pending' | 'submitted' | 'completed' | 'failed';
  idempotency_key: string;
  provider_job_id: string | null;
  provider_asset_ref: string | null;
  produced_duration_seconds: number | null;
  failure_class: string | null;
  script_version_id: string | null;
}
const ATTEMPT_COLUMNS =
  'id, tenant_id, content_item_id, attempt_number, kind, status, idempotency_key, ' +
  'provider_job_id, provider_asset_ref, produced_duration_seconds, failure_class, script_version_id';
const toAttempt = (r: AttemptRow): GenerationAttemptRecord => ({
  id: r.id,
  tenantId: r.tenant_id,
  contentItemId: r.content_item_id,
  attemptNumber: r.attempt_number,
  kind: r.kind,
  status: r.status,
  idempotencyKey: r.idempotency_key,
  providerJobId: r.provider_job_id,
  providerAssetRef: r.provider_asset_ref,
  producedDurationSeconds: r.produced_duration_seconds,
  failureClass: r.failure_class,
  scriptVersionId: r.script_version_id,
});

interface IngestionRow {
  id: string;
  tenant_id: string;
  attempt_id: string;
  provider_asset_ref: string;
  state: 'pending' | 'retrying' | 'succeeded' | 'failed';
  attempts: number;
  media_asset_id: string | null;
}
const INGESTION_COLUMNS = 'id, tenant_id, attempt_id, provider_asset_ref, state, attempts, media_asset_id';
const toIngestion = (r: IngestionRow): AssetIngestionRecord => ({
  id: r.id,
  tenantId: r.tenant_id,
  attemptId: r.attempt_id,
  providerAssetRef: r.provider_asset_ref,
  state: r.state,
  attempts: r.attempts,
  mediaAssetId: r.media_asset_id,
});

interface QaRow {
  id: string;
  content_item_id: string;
  attempt_id: string;
  reviewer_id: string;
  verdict: 'pass' | 'fail';
}
const toQa = (r: QaRow): QaRecordRow => ({
  id: r.id,
  contentItemId: r.content_item_id,
  attemptId: r.attempt_id,
  reviewerId: r.reviewer_id,
  verdict: r.verdict,
});
