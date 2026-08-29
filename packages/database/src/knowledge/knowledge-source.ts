import { createHash, randomUUID } from 'node:crypto';
import type {
  KnowledgeFailureReason,
  KnowledgeSourceKind,
  KnowledgeSourceOrigin,
  KnowledgeSourceStatus,
} from '@vyra/contracts';
import { withIdempotencyKey } from '../idempotency';
import { writeDomainEvent } from '../outbox';
import type { TenantTransaction } from '../tenant-context';

/**
 * `knowledge_source` repository primitives (P9.01, P9.03, P9.09).
 *
 * Raw parameterised SQL on `tx.client`, exactly like `outbox.ts` and
 * `webhook-events.ts` — every call runs inside the caller's `TenantContext`
 * transaction, so RLS is the second layer behind the `tenant_id` predicate
 * every statement here already carries explicitly (FF-05's own standard,
 * applied consistently rather than only at the vector query).
 */

export interface KnowledgeSourceRecord {
  id: string;
  tenantId: string;
  kind: KnowledgeSourceKind;
  origin: KnowledgeSourceOrigin;
  status: KnowledgeSourceStatus;
  version: number;
  contentHash: string | null;
  declaredContentType: string;
  declaredByteSize: number;
  actualByteSize: number | null;
  sourceUri: string;
  uploadedBy: string;
  supersededBy: string | null;
  failureReason: KnowledgeFailureReason | null;
  createdAt: Date;
  updatedAt: Date;
}

interface SourceRow {
  id: string;
  tenant_id: string;
  kind: KnowledgeSourceKind;
  origin: KnowledgeSourceOrigin;
  status: KnowledgeSourceStatus;
  version: number;
  content_hash: string | null;
  declared_content_type: string;
  declared_byte_size: string;
  actual_byte_size: string | null;
  source_uri: string;
  uploaded_by: string;
  superseded_by: string | null;
  failure_reason: KnowledgeFailureReason | null;
  created_at: Date;
  updated_at: Date;
}

const fromRow = (row: SourceRow): KnowledgeSourceRecord => ({
  id: row.id,
  tenantId: row.tenant_id,
  kind: row.kind,
  origin: row.origin,
  status: row.status,
  version: row.version,
  contentHash: row.content_hash,
  declaredContentType: row.declared_content_type,
  declaredByteSize: Number(row.declared_byte_size),
  actualByteSize: row.actual_byte_size === null ? null : Number(row.actual_byte_size),
  sourceUri: row.source_uri,
  uploadedBy: row.uploaded_by,
  supersededBy: row.superseded_by,
  failureReason: row.failure_reason,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const SOURCE_COLUMNS = `id, tenant_id, kind, origin, status, version, content_hash,
  declared_content_type, declared_byte_size, actual_byte_size, source_uri,
  uploaded_by, superseded_by, failure_reason, created_at, updated_at`;

export interface RegisterSourceInput {
  kind: KnowledgeSourceKind;
  origin: KnowledgeSourceOrigin;
  declaredContentType: string;
  declaredByteSize: number;
  sourceUri: string;
  uploadedBy: string;
  /** Defaults to 1. A reprocess passes the incremented version explicitly (P9.09 AC-2). */
  version?: number;
}

/** P9.01 AC-2 — records origin, declared type, size and status=received (AC-1 example). */
export async function registerSource(
  tx: TenantTransaction,
  input: RegisterSourceInput,
): Promise<{ id: string }> {
  const id = randomUUID();
  await tx.client.query(
    `INSERT INTO knowledge_source
       (id, tenant_id, kind, origin, status, version, declared_content_type,
        declared_byte_size, source_uri, uploaded_by)
     VALUES ($1, $2, $3, $4, 'received', $5, $6, $7, $8, $9)`,
    [
      id,
      tx.tenantId,
      input.kind,
      input.origin,
      input.version ?? 1,
      input.declaredContentType,
      input.declaredByteSize,
      input.sourceUri,
      input.uploadedBy,
    ],
  );
  await recordStatusHistory(tx, { sourceId: id, status: 'received' });
  return { id };
}

/** ADR-0037 (P22.04 AC-4) — append-only alongside `updateSourceStatus`'s own write; never a second status-writing mechanism. */
async function recordStatusHistory(
  tx: TenantTransaction,
  input: { sourceId: string; status: KnowledgeSourceStatus; failureReason?: KnowledgeFailureReason },
): Promise<void> {
  await tx.client.query(
    `INSERT INTO knowledge_source_status_history (id, tenant_id, source_id, status, failure_reason)
     VALUES ($1, $2, $3, $4, $5)`,
    [randomUUID(), tx.tenantId, input.sourceId, input.status, input.failureReason ?? null],
  );
}

/**
 * P9.01 AC-4 — registration and enqueue happen in the same transaction,
 * through the P7 outbox (ADR-0009): ingestion is never invoked inline, and
 * an event can never claim a registration the database did not also commit.
 */
export async function registerAndEnqueueSource(
  tx: TenantTransaction,
  input: RegisterSourceInput,
  correlationId: string,
): Promise<{ id: string }> {
  const { id } = await registerSource(tx, input);
  await writeDomainEvent(tx, {
    type: 'KnowledgeSourceReceived',
    payload: { sourceId: id },
    correlationId,
    schemaVersion: 1,
  });
  return { id };
}

export async function findSourceById(
  tx: TenantTransaction,
  id: string,
): Promise<KnowledgeSourceRecord | null> {
  const result = await tx.client.query<SourceRow>(
    `SELECT ${SOURCE_COLUMNS} FROM knowledge_source WHERE id = $1 AND tenant_id = $2`,
    [id, tx.tenantId],
  );
  return result.rows[0] ? fromRow(result.rows[0]) : null;
}

/** I-KN2 — the currently-active (non-superseded) row for a content hash, if any. */
export async function findActiveSourceByHash(
  tx: TenantTransaction,
  contentHash: string,
): Promise<KnowledgeSourceRecord | null> {
  const result = await tx.client.query<SourceRow>(
    `SELECT ${SOURCE_COLUMNS} FROM knowledge_source
      WHERE tenant_id = $1 AND content_hash = $2 AND superseded_by IS NULL`,
    [tx.tenantId, contentHash],
  );
  return result.rows[0] ? fromRow(result.rows[0]) : null;
}

export interface RecordContentHashInput {
  id: string;
  contentHash: string;
  actualByteSize: number;
}

/** Set once the ingestion worker has streamed and hashed the bytes (P9.01 context). */
export async function recordContentHash(
  tx: TenantTransaction,
  input: RecordContentHashInput,
): Promise<void> {
  await tx.client.query(
    `UPDATE knowledge_source
        SET content_hash = $3, actual_byte_size = $4, updated_at = now()
      WHERE id = $1 AND tenant_id = $2`,
    [input.id, tx.tenantId, input.contentHash, input.actualByteSize],
  );
}

export interface UpdateSourceStatusInput {
  id: string;
  status: KnowledgeSourceStatus;
  /** Required when `status = 'failed'` (FR-KN04 — never a generic failure). */
  failureReason?: KnowledgeFailureReason;
}

export async function updateSourceStatus(
  tx: TenantTransaction,
  input: UpdateSourceStatusInput,
): Promise<void> {
  await tx.client.query(
    `UPDATE knowledge_source
        SET status = $3, failure_reason = $4, updated_at = now()
      WHERE id = $1 AND tenant_id = $2`,
    [input.id, tx.tenantId, input.status, input.failureReason ?? null],
  );
  await recordStatusHistory(tx, { sourceId: input.id, status: input.status, failureReason: input.failureReason });
}

export interface SourceStatusHistoryEntry {
  status: KnowledgeSourceStatus;
  failureReason: KnowledgeFailureReason | null;
  recordedAt: Date;
}

/** ADR-0037 (P22.04 AC-4) — the source drawer's processing history, oldest first. */
export async function listStatusHistory(tx: TenantTransaction, sourceId: string): Promise<SourceStatusHistoryEntry[]> {
  const result = await tx.client.query<{ status: KnowledgeSourceStatus; failure_reason: KnowledgeFailureReason | null; recorded_at: Date }>(
    `SELECT status, failure_reason, recorded_at FROM knowledge_source_status_history
      WHERE tenant_id = $1 AND source_id = $2
      ORDER BY recorded_at ASC`,
    [tx.tenantId, sourceId],
  );
  return result.rows.map((r) => ({ status: r.status, failureReason: r.failure_reason, recordedAt: r.recorded_at }));
}

/** Retire `oldId` in favour of `newId` — the one dedup/versioning primitive (I-KN2, P9.03 AC-2). */
export async function supersedeSource(
  tx: TenantTransaction,
  input: { oldId: string; newId: string },
): Promise<void> {
  await tx.client.query(
    `UPDATE knowledge_source
        SET superseded_by = $3, updated_at = now()
      WHERE id = $1 AND tenant_id = $2`,
    [input.oldId, tx.tenantId, input.newId],
  );
}

export interface ListSourcesOptions {
  limit?: number;
  status?: KnowledgeSourceStatus;
}

/** P9.09 AC-1 — processing status visible per source. */
export async function listSourcesByTenant(
  tx: TenantTransaction,
  options: ListSourcesOptions = {},
): Promise<KnowledgeSourceRecord[]> {
  const limit = options.limit ?? 100;
  if (options.status) {
    const result = await tx.client.query<SourceRow>(
      `SELECT ${SOURCE_COLUMNS} FROM knowledge_source
        WHERE tenant_id = $1 AND status = $2
        ORDER BY created_at DESC LIMIT $3`,
      [tx.tenantId, options.status, limit],
    );
    return result.rows.map(fromRow);
  }
  const result = await tx.client.query<SourceRow>(
    `SELECT ${SOURCE_COLUMNS} FROM knowledge_source
      WHERE tenant_id = $1
      ORDER BY created_at DESC LIMIT $2`,
    [tx.tenantId, limit],
  );
  return result.rows.map(fromRow);
}

/**
 * Real delete, cascading to chunks via the FK (P9.09 AC-3, `api-contracts.md`
 * §3.6 "real delete incl. chunks"). Returns whether a row was actually removed
 * so a caller can distinguish "already gone" from "deleted".
 */
export async function deleteSource(
  tx: TenantTransaction,
  id: string,
): Promise<{ deleted: boolean }> {
  const result = await tx.client.query(
    `DELETE FROM knowledge_source WHERE id = $1 AND tenant_id = $2`,
    [id, tx.tenantId],
  );
  return { deleted: (result.rowCount ?? 0) > 0 };
}

/** P9.09 AC-4 — per-tenant source-count limit input. Active = not superseded. */
export async function countActiveSources(tx: TenantTransaction): Promise<number> {
  const result = await tx.client.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM knowledge_source
      WHERE tenant_id = $1 AND superseded_by IS NULL`,
    [tx.tenantId],
  );
  return Number(result.rows[0]?.count ?? '0');
}

/** P9.09 AC-4 — per-tenant total-size limit input. Active = not superseded. */
export async function sumActiveDeclaredBytes(tx: TenantTransaction): Promise<number> {
  const result = await tx.client.query<{ total: string | null }>(
    `SELECT COALESCE(sum(declared_byte_size), 0)::text AS total FROM knowledge_source
      WHERE tenant_id = $1 AND superseded_by IS NULL`,
    [tx.tenantId],
  );
  return Number(result.rows[0]?.total ?? '0');
}

export class SourceNotFoundError extends Error {
  constructor(sourceId: string) {
    super(`knowledge_source "${sourceId}" was not found for this tenant`);
    this.name = 'SourceNotFoundError';
  }
}

export interface ReprocessSourceInput {
  sourceId: string;
  actorId: string;
  /** The client's own retry key — `architecture.md` §7's "Idempotency-Key header + actor + route" surface. */
  idempotencyKey: string;
  correlationId: string;
}

/**
 * P9.09 AC-2 — "Reprocessing is idempotent under the P7.05 keys and produces
 * a new version." A repeat call with the *same* `idempotencyKey` (a client
 * retry) returns the original outcome rather than creating a second new
 * version (ADR-0030); a *different* `idempotencyKey` is a genuinely new
 * reprocess request and creates its own new version, exactly like calling
 * the route again deliberately.
 */
export async function reprocessSource(
  tx: TenantTransaction,
  input: ReprocessSourceInput,
): Promise<{ id: string }> {
  return withIdempotencyKey(
    tx,
    {
      key: input.idempotencyKey,
      actorId: input.actorId,
      route: 'knowledge-source.reprocess',
      requestHash: createHash('sha256').update(input.sourceId).digest('hex'),
    },
    async () => {
      const existing = await findSourceById(tx, input.sourceId);
      if (!existing) throw new SourceNotFoundError(input.sourceId);

      return registerAndEnqueueSource(
        tx,
        {
          kind: existing.kind,
          origin: existing.origin,
          declaredContentType: existing.declaredContentType,
          declaredByteSize: existing.declaredByteSize,
          sourceUri: existing.sourceUri,
          uploadedBy: existing.uploadedBy,
          version: existing.version + 1,
        },
        input.correlationId,
      );
    },
  );
}
