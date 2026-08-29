-- 0032 — knowledge_source_status_history (P22.04 AC-4, ADR-0037 additive
-- minimal extension).
--
-- `knowledge_source.status` overwrites in place — nothing has ever recorded
-- the sequence a source moved through (received -> parsing -> chunking ->
-- embedding -> ready|failed). This table is an append-only log alongside
-- it, written by the one existing sanctioned write path
-- (`updateSourceStatus`, `packages/database/src/knowledge/knowledge-
-- source.ts`) — never a second status-writing mechanism.
--
-- database-schema.md §3.3 pattern: client-owned, tenant_id, ENABLE + FORCE
-- RLS, the isolation policy, composite index and grants together with the
-- table (migrations.md §2).

CREATE TABLE knowledge_source_status_history (
  id             uuid PRIMARY KEY,
  tenant_id      uuid NOT NULL REFERENCES tenant(id),
  source_id      uuid NOT NULL REFERENCES knowledge_source(id) ON DELETE CASCADE,
  status         knowledge_source_status NOT NULL,
  failure_reason knowledge_failure_reason,
  recorded_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX knowledge_source_status_history_source_idx
  ON knowledge_source_status_history (tenant_id, source_id, recorded_at);

ALTER TABLE knowledge_source_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_source_status_history FORCE ROW LEVEL SECURITY;

CREATE POLICY knowledge_source_status_history_tenant_isolation ON knowledge_source_status_history
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT ON knowledge_source_status_history TO vyra_app;
