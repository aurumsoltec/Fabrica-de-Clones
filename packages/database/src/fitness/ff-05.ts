import type { PoolClient } from 'pg';

/**
 * FF-05 — "Vector retrieval filters tenancy in SQL" (P9.05, P9.10).
 *
 * `fitness-functions.md` FF-05: "no application-side post-filtering of
 * embedding results... a static check that every query containing `<=>` also
 * contains `tenant_id`... an integration test seeding two tenants with
 * near-identical vectors and asserting tenant B's chunk never appears in
 * tenant A's result **and** is not present in the pre-filter result set."
 *
 * The static half lives in `scripts/fitness/lib/vector-tenancy.mjs` (run
 * without a database by `pnpm fitness`, same shape as FF-22). This is the
 * live-schema half: it proves the HNSW index pgvector retrieval actually runs
 * against exists, mirroring FF-01's and FF-24's own split between a
 * structural check and a live one.
 */

export interface Ff05Violation {
  rule: 'missing-hnsw-index' | 'rls-not-forced';
  message: string;
}

export async function checkKnowledgeChunkIndexing(client: PoolClient): Promise<Ff05Violation[]> {
  const violations: Ff05Violation[] = [];

  const index = await client.query<{ indexdef: string }>(
    `SELECT indexdef FROM pg_indexes
      WHERE tablename = 'knowledge_chunk' AND indexname = 'knowledge_chunk_embedding_hnsw_idx'`,
  );
  if (index.rows.length === 0 || !/USING hnsw/i.test(index.rows[0]!.indexdef)) {
    violations.push({
      rule: 'missing-hnsw-index',
      message:
        'knowledge_chunk has no HNSW index on embedding — ADR-0007 / database-schema.md §3.3',
    });
  }

  const rls = await client.query<{ relforcerowsecurity: boolean }>(
    `SELECT relforcerowsecurity FROM pg_class WHERE relname = 'knowledge_chunk'`,
  );
  if (!rls.rows[0]?.relforcerowsecurity) {
    violations.push({
      rule: 'rls-not-forced',
      message:
        'knowledge_chunk does not FORCE ROW LEVEL SECURITY — FF-05 relies on RLS as the second layer behind the SQL predicate',
    });
  }

  return violations;
}
