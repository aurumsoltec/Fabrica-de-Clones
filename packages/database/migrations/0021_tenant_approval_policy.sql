-- 0021 — per-tenant approval policy (P8.09, FR-AP01/AP02, ADR-0033).
--
-- Not in database-schema.md §3.4's abridged listing (that section predates
-- P8.09's decomposition into MANUAL/AUTO per tenant); it is a natural, minimal
-- extension of the same tenant-scoped-table convention (§2).
--
-- `qa_approval_mode` deliberately does NOT exist here: FR-AP05/ADR-0033 make
-- VYRA QA (T13) HUMAN_REQUIRED and non-tenant-configurable — modelling it as
-- a per-tenant column would imply otherwise. Only the tenant's own acceptance
-- steps (T05/T06 script, T15/T16 video) are configurable.

CREATE TYPE approval_mode AS ENUM ('MANUAL', 'AUTO');

CREATE TABLE tenant_approval_policy (
  tenant_id             uuid PRIMARY KEY REFERENCES tenant(id),
  script_approval_mode  approval_mode NOT NULL DEFAULT 'MANUAL',
  video_approval_mode   approval_mode NOT NULL DEFAULT 'MANUAL',
  updated_at            timestamptz NOT NULL DEFAULT now(),
  updated_by            uuid REFERENCES "user"(id)
);

ALTER TABLE tenant_approval_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_approval_policy FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_approval_policy_tenant_isolation ON tenant_approval_policy
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

-- No absent row is a policy state: T05/T15's default-to-MANUAL semantics
-- read a missing row as MANUAL rather than requiring a row to exist per
-- tenant (AC-1); the grant still allows the ADMIN-only write path (P8.09) to
-- create/update one when a tenant opts into AUTO.
GRANT SELECT, INSERT, UPDATE ON tenant_approval_policy TO vyra_app;
