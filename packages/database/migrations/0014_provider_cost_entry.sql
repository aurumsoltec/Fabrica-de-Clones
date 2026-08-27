-- 0014 — provider_cost_entry, append-only, separate from client usage (P6.04).
--
-- provider-cost-ledger.md. database-schema.md §2.1, §3.5. ADR-0025.
--
-- Client usage (usage_ledger_entry) and VYRA provider cost never share a row
-- (module 19 invariant). `tenant_id` is nullable per the §2.1 sanctioned
-- exception (this table is already in that allowlist —
-- `src/fitness/ff-01.ts`): some costs are platform-level and unallocable
-- (e.g. a monthly AWS allocation job).

CREATE TYPE provider_cost_source AS ENUM ('provider_api', 'estimated', 'manual');

CREATE TABLE provider_cost_entry (
  id                      uuid PRIMARY KEY,
  -- Nullable — §2.1. Set when the cost is attributable to a tenant's attempt;
  -- NULL for unallocable platform-level cost (e.g. AWS monthly allocation).
  tenant_id               uuid REFERENCES tenant(id),
  provider                text NOT NULL,
  cost_type               text NOT NULL,
  provider_ref            text NOT NULL,
  -- Forward reference to generation_attempt (P8/P11, out of scope — NG3).
  generation_attempt_id   uuid,
  -- GATE-COST01 — never fabricated. NULL is legitimate, but only paired
  -- with a recorded reason (AC-3).
  amount_micros           bigint,
  currency                text NOT NULL,
  source                  provider_cost_source NOT NULL,
  cost_unavailable_reason text,
  recorded_at             timestamptz NOT NULL DEFAULT now(),
  CHECK (char_length(currency) = 3),
  CHECK (amount_micros IS NULL OR amount_micros >= 0),
  -- AC-3 — a null cost must carry an explicit reason; it is never fabricated.
  CHECK (amount_micros IS NOT NULL OR cost_unavailable_reason IS NOT NULL)
);

-- The decisive constraint (ADR-0025): recording the same provider event
-- twice for the same cost type cannot create two cost rows.
CREATE UNIQUE INDEX provider_cost_once
  ON provider_cost_entry (provider, provider_ref, cost_type);

CREATE INDEX provider_cost_entry_tenant_idx
  ON provider_cost_entry (tenant_id)
  WHERE tenant_id IS NOT NULL;
CREATE INDEX provider_cost_entry_attempt_idx
  ON provider_cost_entry (generation_attempt_id)
  WHERE generation_attempt_id IS NOT NULL;

ALTER TABLE provider_cost_entry ENABLE ROW LEVEL SECURITY;
ALTER TABLE provider_cost_entry FORCE ROW LEVEL SECURITY;

-- §2.1 policy shape (same as audit_record and session, 0003).
CREATE POLICY provider_cost_entry_isolation ON provider_cost_entry
  USING (
    tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid
    OR (tenant_id IS NULL AND current_setting('vyra.scope', true) = 'platform')
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid
    OR (tenant_id IS NULL AND current_setting('vyra.scope', true) = 'platform')
  );

-- FF-11 / P6.04 AC-2 — append-only, same enforcement shape as audit_record
-- and usage_ledger_entry.
GRANT SELECT, INSERT ON provider_cost_entry TO vyra_app;
REVOKE UPDATE, DELETE ON provider_cost_entry FROM vyra_app;

CREATE FUNCTION provider_cost_entry_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'provider_cost_entry is append-only (FF-11); % is rejected', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER provider_cost_entry_no_update
  BEFORE UPDATE OR DELETE ON provider_cost_entry
  FOR EACH ROW EXECUTE FUNCTION provider_cost_entry_append_only();
