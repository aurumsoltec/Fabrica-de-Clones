-- 0008 — provider_capability_snapshot and digital_twin (P5.04).
--
-- database-schema.md §2 already reserves `provider_capability_snapshot` on
-- the FF-01 platform-owned allowlist (packages/database/src/fitness/ff-01.ts);
-- this migration is what actually creates it, alongside the twin it backs.
-- `workflows-state-machines.md` §3 fixes the lifecycle; `prd.md` §12.2 (NG3)
-- forbids more than one Digital Twin per client, enforced below by a partial
-- unique index rather than application-side counting.

CREATE TYPE digital_twin_status AS ENUM (
  'draft', 'provisioning', 'active', 'suspended', 'revoked', 'failed'
);
CREATE TYPE revocation_propagation_status AS ENUM ('pending', 'succeeded', 'failed');

-- ── provider_capability_snapshot — platform-owned (database-schema.md §2) ──
CREATE TABLE provider_capability_snapshot (
  id           uuid PRIMARY KEY,
  provider_ref jsonb NOT NULL,
  capabilities jsonb NOT NULL,
  fetched_at   timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT ON provider_capability_snapshot TO vyra_app;

-- ── digital_twin — client-owned (database-schema.md §3.2) ──────────────────
CREATE TABLE digital_twin (
  id                          uuid PRIMARY KEY,
  tenant_id                   uuid NOT NULL REFERENCES tenant(id),
  provider_ref                jsonb,
  engine                      text,
  status                      digital_twin_status NOT NULL DEFAULT 'draft',
  capability_snapshot_id      uuid REFERENCES provider_capability_snapshot(id),
  -- I-TW1 — a twin may only enter `active` when consent is active; this is
  -- the consent it was provisioned under (FF-30's guard reads it).
  consent_id                  uuid NOT NULL REFERENCES consent(id),
  -- P5.06 AC-2 — propagation to the bound provider, tracked with its own
  -- status and retry budget. NULL until a revocation is initiated.
  revocation_propagation_state revocation_propagation_status,
  revocation_attempts         integer NOT NULL DEFAULT 0,
  revocation_last_error       text,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX digital_twin_tenant_idx ON digital_twin (tenant_id);
CREATE INDEX digital_twin_consent_idx ON digital_twin (consent_id);

-- prd.md §12.2 NG3 — at most one Digital Twin per client that is not already
-- revoked or failed. A revoked/failed twin frees the slot for a new one.
CREATE UNIQUE INDEX digital_twin_one_live_per_tenant_idx
  ON digital_twin (tenant_id) WHERE status NOT IN ('revoked', 'failed');

ALTER TABLE digital_twin ENABLE ROW LEVEL SECURITY;
ALTER TABLE digital_twin FORCE ROW LEVEL SECURITY;

CREATE POLICY digital_twin_tenant_isolation ON digital_twin
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON digital_twin TO vyra_app;
