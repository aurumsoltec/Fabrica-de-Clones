import type { TenantTransaction } from '../tenant-context';

/**
 * pgvector retrieval, filtered in SQL (P9.05, FF-05, FR-KN03, ADR-0007).
 *
 * `knowledge-engine.md` §4's query, extended with a join to `knowledge_source`
 * so a superseded or non-`ready` source's chunks are never returned even
 * though the row still physically exists (deletion is real for a tenant's own
 * delete, but supersession keeps history — retrieval must not surface it).
 *
 * FF-05's static check greps for a `<=>` query that also names `tenant_id`;
 * the predicate is written directly against `knowledge_chunk.tenant_id`
 * (never only against the joined table) so the check is satisfied by
 * construction, not by coincidence of the join.
 *
 * There is deliberately no overload that omits `tenantId` (AC-3): the only
 * entry point is `TenantTransaction`, so an unscoped call is inexpressible —
 * matching `TenantContext`'s own "no repository method that omits it" rule
 * (`architecture.md` §5).
 */

export interface RetrieveChunksInput {
  /** The query embedding, same dimensionality as `knowledge_chunk.embedding`. */
  embedding: number[];
  limit: number;
}

export interface RetrievedChunk {
  chunkId: string;
  sourceId: string;
  text: string;
  /** Cosine similarity, 1 - distance. Higher is closer. */
  score: number;
}

const toHalfvecLiteral = (embedding: number[]): string => `[${embedding.join(',')}]`;

/**
 * AC-1 — tenant filter is a SQL predicate on `knowledge_chunk` itself, not a
 * post-filter in application code (FF-05).
 * AC-2 — runs on `tx.client`, inside the `TenantContext` transaction the
 * caller already opened, so RLS applies as the second layer.
 * AC-4 — the vector parameter is bound (`$1::halfvec`), never interpolated
 * (FF-22); `limit` is bound too, never spliced into the SQL text.
 */
export async function retrieveChunks(
  tx: TenantTransaction,
  input: RetrieveChunksInput,
): Promise<RetrievedChunk[]> {
  const result = await tx.client.query<{
    id: string;
    source_id: string;
    text: string;
    score: number;
  }>(
    `SELECT c.id, c.source_id, c.text, 1 - (c.embedding <=> $1::halfvec) AS score
       FROM knowledge_chunk c
       JOIN knowledge_source s
         ON s.id = c.source_id AND s.tenant_id = c.tenant_id
      WHERE c.tenant_id = $2
        AND s.tenant_id = $2
        AND s.superseded_by IS NULL
        AND s.status = 'ready'
      ORDER BY c.embedding <=> $1::halfvec
      LIMIT $3`,
    [toHalfvecLiteral(input.embedding), tx.tenantId, input.limit],
  );

  return result.rows.map((row) => ({
    chunkId: row.id,
    sourceId: row.source_id,
    text: row.text,
    score: row.score,
  }));
}
