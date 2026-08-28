-- 0024 — retrieval_trace (P9.08).
--
-- database-schema.md §3.3, §5. `content_item_id` has no FK yet: `content_item`
-- does not exist until P10/content epics; P9 stops at retrieval (NG1). It is
-- set once a generation consumes the trace.

CREATE TABLE retrieval_trace (
  id               uuid PRIMARY KEY,
  tenant_id        uuid NOT NULL REFERENCES tenant(id),
  content_item_id  uuid,
  query            text NOT NULL,
  chunk_ids        uuid[] NOT NULL,
  scores           real[] NOT NULL,
  retrieved_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX retrieval_trace_tenant_time_idx ON retrieval_trace (tenant_id, retrieved_at);
CREATE INDEX retrieval_trace_content_item_idx ON retrieval_trace (content_item_id);

ALTER TABLE retrieval_trace ENABLE ROW LEVEL SECURITY;
ALTER TABLE retrieval_trace FORCE ROW LEVEL SECURITY;

CREATE POLICY retrieval_trace_tenant_isolation ON retrieval_trace
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON retrieval_trace TO vyra_app;
