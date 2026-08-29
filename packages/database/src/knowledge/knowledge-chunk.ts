import { randomUUID } from 'node:crypto';
import type { TenantTransaction } from '../tenant-context';

/**
 * `knowledge_chunk` repository primitives (P9.03, P9.04).
 *
 * A chunk row is written only once its embedding exists — the embedding
 * stage persists both together — which is what makes the column's fixed
 * `halfvec(N)` width the DB-enforced backstop for P9.04 AC-4 (`21P07 —
 * different vector dimensions` on a mismatched INSERT, mapped to
 * `EmbeddingDimensionMismatchError` below).
 */

export interface ChunkToInsert {
  ordinal: number;
  text: string;
  tokenCount: number;
  embedding: number[];
}

/** Postgres formats a vector/halfvec parameter as `[v1,v2,...]` text, cast on the way in. */
const toHalfvecLiteral = (embedding: number[]): string => `[${embedding.join(',')}]`;

export class EmbeddingDimensionMismatchError extends Error {
  constructor(cause: unknown) {
    super(
      'embedding vector width does not match the configured knowledge_chunk.embedding ' +
        'column dimension — a model change must go through the expand/contract procedure ' +
        '(migrations.md §4), never an in-place write.',
    );
    this.name = 'EmbeddingDimensionMismatchError';
    this.cause = cause;
  }
}

/**
 * pgvector reports a width mismatch as a plain data-exception with a message
 * naming "different vector dimensions" or "expected N dimensions" — it does
 * not mint its own SQLSTATE. Matching on message text (never surfaced to a
 * caller — this function converts it to the classified error above) is the
 * only reliable signal across pgvector versions.
 */
function isDimensionMismatch(error: unknown): boolean {
  const message =
    typeof error === 'object' && error !== null && 'message' in error
      ? String((error as { message?: unknown }).message ?? '')
      : '';
  return /different vector dimensions|expected \d+ dimensions/i.test(message);
}

/**
 * Insert a source's full chunk set in one transaction-scoped batch.
 *
 * P9.04 AC-4 — a dimension mismatch (a swapped embedding model whose output
 * width differs from the configured column) is a thrown, classified error,
 * never a silently stored incompatible row.
 */
export async function insertChunks(
  tx: TenantTransaction,
  sourceId: string,
  chunks: readonly ChunkToInsert[],
): Promise<{ count: number }> {
  for (const chunk of chunks) {
    try {
      await tx.client.query(
        `INSERT INTO knowledge_chunk (id, tenant_id, source_id, ordinal, text, token_count, embedding)
         VALUES ($1, $2, $3, $4, $5, $6, $7::halfvec)`,
        [
          randomUUID(),
          tx.tenantId,
          sourceId,
          chunk.ordinal,
          chunk.text,
          chunk.tokenCount,
          toHalfvecLiteral(chunk.embedding),
        ],
      );
    } catch (error) {
      if (isDimensionMismatch(error)) throw new EmbeddingDimensionMismatchError(error);
      throw error;
    }
  }
  return { count: chunks.length };
}

/**
 * Move an existing chunk set onto a new source id — the dedup/reprocess
 * primitive (I-KN2, P9.03 AC-3 "not embedded twice"): identical content never
 * pays for a second embedding call, it is reattached to the now-canonical
 * source instead.
 */
export async function reassignChunks(
  tx: TenantTransaction,
  input: { fromSourceId: string; toSourceId: string },
): Promise<{ count: number }> {
  const result = await tx.client.query(
    `UPDATE knowledge_chunk SET source_id = $3
      WHERE tenant_id = $1 AND source_id = $2`,
    [tx.tenantId, input.fromSourceId, input.toSourceId],
  );
  return { count: result.rowCount ?? 0 };
}

export async function countChunksForSource(
  tx: TenantTransaction,
  sourceId: string,
): Promise<number> {
  const result = await tx.client.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM knowledge_chunk WHERE tenant_id = $1 AND source_id = $2`,
    [tx.tenantId, sourceId],
  );
  return Number(result.rows[0]?.count ?? '0');
}

export interface ChunkRecord {
  id: string;
  sourceId: string;
  ordinal: number;
  text: string;
}

/**
 * ADR-0036 — `GET /studio/retrieval-traces/{id}` (P15.12 dependency
 * closure) resolves a trace's `chunkIds` back to their text. Tenant-filtered
 * in SQL (FF-05) via `tx.tenantId`, never trusting the id list alone.
 */
export async function findChunksByIds(tx: TenantTransaction, ids: readonly string[]): Promise<ChunkRecord[]> {
  if (ids.length === 0) return [];
  const result = await tx.client.query<{ id: string; source_id: string; ordinal: number; text: string }>(
    `SELECT id, source_id, ordinal, text FROM knowledge_chunk WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
    [tx.tenantId, ids],
  );
  return result.rows.map((r) => ({ id: r.id, sourceId: r.source_id, ordinal: r.ordinal, text: r.text }));
}

/** ADR-0037 (P22.04 AC-4) — the source drawer's chunk preview, ordered for reading, capped so a large source cannot flood the response. */
export async function listChunksForSource(
  tx: TenantTransaction,
  sourceId: string,
  limit = 50,
): Promise<ChunkRecord[]> {
  const result = await tx.client.query<{ id: string; source_id: string; ordinal: number; text: string }>(
    `SELECT id, source_id, ordinal, text FROM knowledge_chunk
      WHERE tenant_id = $1 AND source_id = $2 ORDER BY ordinal ASC LIMIT $3`,
    [tx.tenantId, sourceId, limit],
  );
  return result.rows.map((r) => ({ id: r.id, sourceId: r.source_id, ordinal: r.ordinal, text: r.text }));
}
