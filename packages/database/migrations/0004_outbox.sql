-- 0004 — domain_event transactional outbox (P7.01).
--
-- database-schema.md §3.7, §5. Nullable tenant_id (§2.1 exception, extended by
-- P7.01): almost every row is a tenant-scoped state change written inside the
-- same transaction as the change (AC-1); NULL is reserved for platform-level
-- events.
--
-- The RLS policy below deliberately differs from audit_record/session: their
-- platform-scope clause only exposes NULL-tenant rows, but the outbox relay
-- (P7.02) must drain every tenant's unpublished events in a single scan, so
-- platform scope here sees every row regardless of tenant_id. Tenant scope
-- still sees only its own tenant's rows, for any future tenant-facing read.

CREATE TABLE domain_event (
  id              uuid PRIMARY KEY,
  tenant_id       uuid REFERENCES tenant(id),
  type            text NOT NULL,
  payload         jsonb NOT NULL,
  occurred_at     timestamptz NOT NULL DEFAULT now(),
  correlation_id  text NOT NULL,
  causation_id    text,
  schema_version  integer NOT NULL,
  published_at    timestamptz,
  attempts        integer NOT NULL DEFAULT 0
);

-- The outbox drain (P7.02 AC-1): the relay scans exactly this partial index.
CREATE INDEX domain_event_unpublished_idx ON domain_event (published_at) WHERE published_at IS NULL;
CREATE INDEX domain_event_tenant_idx ON domain_event (tenant_id, occurred_at);

ALTER TABLE domain_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE domain_event FORCE ROW LEVEL SECURITY;

CREATE POLICY domain_event_isolation ON domain_event
  USING (
    current_setting('vyra.scope', true) = 'platform'
    OR tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid
  )
  WITH CHECK (
    current_setting('vyra.scope', true) = 'platform'
    OR tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid
  );

GRANT SELECT, INSERT, UPDATE ON domain_event TO vyra_app;
