import { randomUUID } from 'node:crypto';
import type { TenantTransaction } from '../tenant-context';

/**
 * `retrieval_trace` repository primitives (P9.08).
 *
 * `knowledge-engine.md` §4: "records which chunks and scores fed each
 * generation, giving end-to-end traceability from published video back to
 * source document." P9 stops before generation exists (NG1), so
 * `contentItemId` starts NULL and P10 links it once a generation consumes the
 * trace (AC-2).
 */

export interface RecordRetrievalTraceInput {
  query: string;
  chunkIds: readonly string[];
  scores: readonly number[];
  contentItemId?: string | null;
}

export interface RetrievalTraceRecord {
  id: string;
  tenantId: string;
  contentItemId: string | null;
  query: string;
  chunkIds: string[];
  scores: number[];
  retrievedAt: Date;
}

/** AC-1 — records the query, the returned chunk ids and their scores, tenant-scoped. */
export async function recordRetrievalTrace(
  tx: TenantTransaction,
  input: RecordRetrievalTraceInput,
): Promise<{ id: string }> {
  if (input.chunkIds.length !== input.scores.length) {
    throw new Error('recordRetrievalTrace: chunkIds and scores must be the same length');
  }
  const id = randomUUID();
  await tx.client.query(
    `INSERT INTO retrieval_trace (id, tenant_id, content_item_id, query, chunk_ids, scores)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, tx.tenantId, input.contentItemId ?? null, input.query, input.chunkIds, input.scores],
  );
  return { id };
}

/** AC-2 — link a previously-recorded trace to the generation it informed. */
export async function linkRetrievalTraceToContentItem(
  tx: TenantTransaction,
  input: { traceId: string; contentItemId: string },
): Promise<void> {
  await tx.client.query(
    `UPDATE retrieval_trace SET content_item_id = $3
      WHERE id = $1 AND tenant_id = $2`,
    [input.traceId, tx.tenantId, input.contentItemId],
  );
}

export async function findRetrievalTraceById(
  tx: TenantTransaction,
  id: string,
): Promise<RetrievalTraceRecord | null> {
  const result = await tx.client.query<{
    id: string;
    tenant_id: string;
    content_item_id: string | null;
    query: string;
    chunk_ids: string[];
    scores: number[];
    retrieved_at: Date;
  }>(
    `SELECT id, tenant_id, content_item_id, query, chunk_ids, scores, retrieved_at
       FROM retrieval_trace WHERE id = $1 AND tenant_id = $2`,
    [id, tx.tenantId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    tenantId: row.tenant_id,
    contentItemId: row.content_item_id,
    query: row.query,
    chunkIds: row.chunk_ids,
    scores: row.scores,
    retrievedAt: row.retrieved_at,
  };
}
