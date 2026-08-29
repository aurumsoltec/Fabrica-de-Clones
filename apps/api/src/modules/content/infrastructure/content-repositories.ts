import { randomUUID } from 'node:crypto';
import type { ContentItemBlockedReason, ContentItemState } from '@vyra/contracts';
import type { PoolClient } from '@vyra/database';
import { ContentItemNotFoundError, ScriptNotFoundError } from '../domain/errors';
import type {
  ContentAuditWriter,
  ContentItemReadRepository,
  ContentItemRecord,
  ContentRequestRecord,
  ContentRequestRepository,
  GenerationAttemptSummary,
  Page,
  ScriptDetail,
  ScriptLock,
  ScriptSummary,
} from '../domain/ports';

/**
 * `api-contracts.md` §1 — cursor pagination, forward-only, opaque to the
 * client. The cursor encodes the last row's `(created_at, id)` — the same
 * pair the `ORDER BY` uses — so paging is stable under concurrent inserts
 * (ADR-0032 rejects OFFSET for exactly this reason).
 */
function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(`${createdAt.toISOString()}|${id}`, 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): { createdAt: string; id: string } {
  const [createdAt, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  if (!createdAt || !id) throw new Error(`malformed cursor: "${cursor}"`);
  return { createdAt, id };
}

interface RequestRow {
  id: string;
  tenant_id: string;
  objective: string;
  subject: string | null;
  channel: string;
  campaign_id: string | null;
  references: string[];
  guidance: string | null;
  format: string | null;
  priority: string | null;
  desired_date: string | null;
  requested_by: string;
  created_at: Date;
}

const toRequestRecord = (r: RequestRow): ContentRequestRecord => ({
  id: r.id,
  tenantId: r.tenant_id,
  objective: r.objective,
  subject: r.subject,
  channel: r.channel,
  campaignId: r.campaign_id,
  references: r.references,
  guidance: r.guidance,
  format: r.format,
  priority: r.priority,
  desiredDate: r.desired_date,
  requestedBy: r.requested_by,
  createdAt: r.created_at,
});

export class PgContentRequestRepository implements ContentRequestRepository {
  constructor(private readonly client: PoolClient) {}

  async findById(tenantId: string, id: string): Promise<ContentRequestRecord | null> {
    const result = await this.client.query<RequestRow>(
      'SELECT * FROM content_request WHERE tenant_id = $1 AND id = $2',
      [tenantId, id],
    );
    return result.rows[0] ? toRequestRecord(result.rows[0]) : null;
  }

  async list(
    tenantId: string,
    params: { cursor: string | null; limit: number },
  ): Promise<Page<ContentRequestRecord>> {
    const conditions = ['tenant_id = $1'];
    const values: unknown[] = [tenantId];
    if (params.cursor) {
      const { createdAt, id } = decodeCursor(params.cursor);
      values.push(createdAt, id);
      conditions.push(`(created_at, id) < ($${values.length - 1}, $${values.length})`);
    }
    values.push(params.limit + 1);

    const result = await this.client.query<RequestRow>(
      `SELECT * FROM content_request WHERE ${conditions.join(' AND ')}
       ORDER BY created_at DESC, id DESC LIMIT $${values.length}`,
      values,
    );
    const rows = result.rows.slice(0, params.limit).map(toRequestRecord);
    const hasMore = result.rows.length > params.limit;
    const last = rows[rows.length - 1];
    return { items: rows, nextCursor: hasMore && last ? encodeCursor(last.createdAt, last.id) : null };
  }
}

interface ItemRow {
  id: string;
  tenant_id: string;
  request_id: string;
  state: ContentItemState;
  current_script_id: string | null;
  current_render_job_id: string | null;
  media_asset_id: string | null;
  campaign_id: string | null;
  blocked_reason_code: ContentItemBlockedReason | null;
  state_entered_at: Date;
  created_at: Date;
  updated_at: Date;
}

const toItemRecord = (r: ItemRow): ContentItemRecord => ({
  id: r.id,
  tenantId: r.tenant_id,
  requestId: r.request_id,
  state: r.state,
  currentScriptId: r.current_script_id,
  currentRenderJobId: r.current_render_job_id,
  mediaAssetId: r.media_asset_id,
  campaignId: r.campaign_id,
  blockedReasonCode: r.blocked_reason_code,
  stateEnteredAt: r.state_entered_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export class PgContentItemReadRepository implements ContentItemReadRepository {
  constructor(private readonly client: PoolClient) {}

  async findById(tenantId: string, id: string): Promise<ContentItemRecord | null> {
    const result = await this.client.query<ItemRow>(
      'SELECT * FROM content_item WHERE tenant_id = $1 AND id = $2',
      [tenantId, id],
    );
    return result.rows[0] ? toItemRecord(result.rows[0]) : null;
  }

  async list(
    tenantId: string,
    params: { cursor: string | null; limit: number; state?: ContentItemState; campaignId?: string; channel?: string },
  ): Promise<Page<ContentItemRecord>> {
    const conditions = ['ci.tenant_id = $1'];
    const values: unknown[] = [tenantId];
    if (params.state) {
      values.push(params.state);
      conditions.push(`ci.state = $${values.length}`);
    }
    if (params.campaignId) {
      values.push(params.campaignId);
      conditions.push(`ci.campaign_id = $${values.length}`);
    }
    if (params.channel) {
      values.push(params.channel);
      conditions.push(`cr.channel = $${values.length}`);
    }
    if (params.cursor) {
      const { createdAt, id } = decodeCursor(params.cursor);
      values.push(createdAt, id);
      conditions.push(`(ci.created_at, ci.id) < ($${values.length - 1}, $${values.length})`);
    }
    values.push(params.limit + 1);

    // `channel` lives on `content_request` (FR-CR03), not `content_item` — the
    // join is present only when the filter is used, since every other
    // caller (no channel filter) has no need to touch content_request at all.
    const result = await this.client.query<ItemRow>(
      `SELECT ci.* FROM content_item ci
       ${params.channel ? 'JOIN content_request cr ON cr.tenant_id = ci.tenant_id AND cr.id = ci.request_id' : ''}
       WHERE ${conditions.join(' AND ')}
       ORDER BY ci.created_at DESC, ci.id DESC LIMIT $${values.length}`,
      values,
    );
    const rows = result.rows.slice(0, params.limit).map(toItemRecord);
    const hasMore = result.rows.length > params.limit;
    const last = rows[rows.length - 1];
    return { items: rows, nextCursor: hasMore && last ? encodeCursor(last.createdAt, last.id) : null };
  }

  async listScriptVersions(tenantId: string, contentItemId: string): Promise<ScriptSummary[]> {
    const result = await this.client.query<{
      id: string;
      content_item_id: string;
      version_number: number;
      status: 'current' | 'superseded' | 'rejected';
      word_count: number;
      estimated_duration_seconds: number;
      created_at: Date;
      body: string;
      rejection_reason: string | null;
    }>(
      `SELECT id, content_item_id, version_number, status, word_count, estimated_duration_seconds, created_at, body, rejection_reason
       FROM script WHERE tenant_id = $1 AND content_item_id = $2 ORDER BY version_number ASC`,
      [tenantId, contentItemId],
    );
    return result.rows.map((r) => ({
      id: r.id,
      contentItemId: r.content_item_id,
      versionNumber: r.version_number,
      status: r.status,
      wordCount: r.word_count,
      rejectionReason: r.rejection_reason,
      estimatedDurationSeconds: r.estimated_duration_seconds,
      createdAt: r.created_at,
      body: r.body,
    }));
  }

  /**
   * ADR-0037 (P22.03 AC-5) — `script_version_number`/`media_asset_id` make
   * the script version -> generation attempt -> media/result chain
   * traceable in one read: `generation_attempt.script_version_id` (added
   * this pass) resolved to its human-readable version number, and the
   * attempt's own `asset_ingestion` row's `media_asset_id` (the existing
   * link an attempt's ingested result already carries) — never a new fact,
   * only two existing columns joined into the one summary this route reads.
   */
  async listGenerationAttempts(tenantId: string, contentItemId: string): Promise<GenerationAttemptSummary[]> {
    const result = await this.client.query<{
      id: string;
      content_item_id: string;
      attempt_number: number;
      kind: 'voice' | 'video';
      status: 'pending' | 'submitted' | 'completed' | 'failed';
      started_at: Date;
      completed_at: Date | null;
      script_version_number: number | null;
      media_asset_id: string | null;
    }>(
      `SELECT ga.id, ga.content_item_id, ga.attempt_number, ga.kind, ga.status, ga.started_at, ga.completed_at,
              s.version_number AS script_version_number, ai.media_asset_id
       FROM generation_attempt ga
       LEFT JOIN script s ON s.tenant_id = ga.tenant_id AND s.id = ga.script_version_id
       LEFT JOIN asset_ingestion ai ON ai.tenant_id = ga.tenant_id AND ai.attempt_id = ga.id
       WHERE ga.tenant_id = $1 AND ga.content_item_id = $2 ORDER BY ga.attempt_number ASC`,
      [tenantId, contentItemId],
    );
    return result.rows.map((r) => ({
      id: r.id,
      contentItemId: r.content_item_id,
      attemptNumber: r.attempt_number,
      kind: r.kind,
      status: r.status,
      startedAt: r.started_at,
      completedAt: r.completed_at,
      scriptVersionNumber: r.script_version_number,
      mediaAssetId: r.media_asset_id,
    }));
  }

  /** ADR-0036 — `GET /content-items/{id}/script` (P15.06): the item's current script, full text + provenance. */
  async findCurrentScript(tenantId: string, contentItemId: string): Promise<ScriptDetail | null> {
    const result = await this.client.query<{
      id: string;
      content_item_id: string;
      version_number: number;
      body: string;
      word_count: number;
      estimated_duration_seconds: number;
      status: 'current' | 'superseded' | 'rejected';
      created_at: Date;
      context_snapshot_id: string | null;
      retrieval_trace_id: string | null;
      prompt_version_id: string | null;
      resolved_model_ref: string | null;
    }>(
      `SELECT s.id, s.content_item_id, s.version_number, s.body, s.word_count,
              s.estimated_duration_seconds, s.status, s.created_at,
              cs.id AS context_snapshot_id, cs.retrieval_trace_id, cs.prompt_version_id, cs.resolved_model_ref
         FROM content_item ci
         JOIN script s ON s.id = ci.current_script_id AND s.tenant_id = ci.tenant_id
         LEFT JOIN context_snapshot cs ON cs.id = s.context_snapshot_id AND cs.tenant_id = s.tenant_id
        WHERE ci.tenant_id = $1 AND ci.id = $2`,
      [tenantId, contentItemId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      contentItemId: row.content_item_id,
      versionNumber: row.version_number,
      body: row.body,
      wordCount: row.word_count,
      estimatedDurationSeconds: row.estimated_duration_seconds,
      status: row.status,
      createdAt: row.created_at,
      provenance: row.context_snapshot_id
        ? {
            contextSnapshotId: row.context_snapshot_id,
            retrievalTraceId: row.retrieval_trace_id,
            promptVersionId: row.prompt_version_id,
            resolvedModelRef: row.resolved_model_ref,
          }
        : null,
    };
  }

  async updateCurrentScriptBody(
    tenantId: string,
    contentItemId: string,
    body: string,
    wordCount: number,
    estimatedDurationSeconds: number,
  ): Promise<ScriptDetail> {
    await this.client.query(
      `UPDATE script SET body = $3, word_count = $4, estimated_duration_seconds = $5
         WHERE tenant_id = $1 AND id = (SELECT current_script_id FROM content_item WHERE tenant_id = $1 AND id = $2)`,
      [tenantId, contentItemId, body, wordCount, estimatedDurationSeconds],
    );
    const updated = await this.findCurrentScript(tenantId, contentItemId);
    if (!updated) throw new ScriptNotFoundError(contentItemId);
    return updated;
  }

  async getScriptLock(tenantId: string, contentItemId: string): Promise<ScriptLock | null> {
    const result = await this.client.query<{ script_locked_by: string | null; script_locked_at: Date | null }>(
      'SELECT script_locked_by, script_locked_at FROM content_item WHERE tenant_id = $1 AND id = $2',
      [tenantId, contentItemId],
    );
    const row = result.rows[0];
    return row ? { lockedBy: row.script_locked_by, lockedAt: row.script_locked_at } : null;
  }

  async setScriptLock(tenantId: string, contentItemId: string, userId: string | null): Promise<ScriptLock> {
    const result = await this.client.query<{ script_locked_by: string | null; script_locked_at: Date | null }>(
      `UPDATE content_item SET script_locked_by = $3, script_locked_at = ${userId ? 'now()' : 'NULL'}
         WHERE tenant_id = $1 AND id = $2
       RETURNING script_locked_by, script_locked_at`,
      [tenantId, contentItemId, userId],
    );
    const row = result.rows[0];
    if (!row) throw new ContentItemNotFoundError(contentItemId);
    return { lockedBy: row.script_locked_by, lockedAt: row.script_locked_at };
  }
}

export class PgContentAuditWriter implements ContentAuditWriter {
  constructor(private readonly client: PoolClient) {}

  async write(entry: {
    tenantId: string;
    actorUserId: string | null;
    actorType: 'portal' | 'internal';
    action: string;
    subjectId: string;
    correlationId: string | null;
    metadata: Record<string, unknown>;
  }): Promise<void> {
    await this.client.query(
      `INSERT INTO audit_record
         (id, tenant_id, actor_user_id, actor_type, action, subject_type, subject_id, correlation_id, metadata)
       VALUES ($1, $2, $3, $4, $5, 'content_item', $6, $7, $8::jsonb)`,
      [
        randomUUID(),
        entry.tenantId,
        entry.actorUserId,
        entry.actorType,
        entry.action,
        entry.subjectId,
        entry.correlationId,
        JSON.stringify(entry.metadata),
      ],
    );
  }
}
