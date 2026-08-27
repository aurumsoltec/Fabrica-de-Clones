-- 0008 — knowledge_chunk (P9.03 chunk shape, P9.04 embedding column).
--
-- database-schema.md §3.3, ADR-0007. `embedding` is NOT NULL: a chunk row is
-- written only once its vector exists (the embedding stage persists chunk and
-- vector together), so the column's fixed width is the sole, DB-enforced
-- backstop for P9.04 AC-4 — a differently-sized vector fails the INSERT
-- outright rather than being stored beside incompatible ones.
--
-- `halfvec(8)` matches `KNOWLEDGE_EMBEDDING_DIMENSIONS`'s default, chosen to
-- match `MockIntelligenceProvider.embed`'s deterministic 8-dimension output
-- (packages/providers/src/mock/adapters.ts) so PROVIDER_MODE=mock round-trips
-- through pgvector with no mismatch (FF-08, NFR-13). Changing the configured
-- dimension for a real embedding model is the expand/contract procedure in
-- migrations.md §4 — add embedding_v2, backfill, swap reads, contract — never
-- an in-place ALTER of this column.

CREATE TABLE knowledge_chunk (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenant(id),
  -- knowledge-engine.md §3: "Deletion of a source cascades to its chunks and
  -- embeddings. Deletion is real, not a flag" — enforced structurally here
  -- rather than by an application-level delete-then-delete sequence.
  source_id   uuid NOT NULL REFERENCES knowledge_source(id) ON DELETE CASCADE,
  ordinal     integer NOT NULL,
  text        text NOT NULL,
  token_count integer NOT NULL,
  embedding   halfvec(8) NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX knowledge_chunk_tenant_source_idx ON knowledge_chunk (tenant_id, source_id);

-- ADR-0007 — HNSW, cosine distance, matching database-schema.md §3.3 exactly.
CREATE INDEX knowledge_chunk_embedding_hnsw_idx
  ON knowledge_chunk USING hnsw (embedding halfvec_cosine_ops)
  WITH (m = 16, ef_construction = 64);

ALTER TABLE knowledge_chunk ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_chunk FORCE ROW LEVEL SECURITY;

CREATE POLICY knowledge_chunk_tenant_isolation ON knowledge_chunk
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON knowledge_chunk TO vyra_app;
