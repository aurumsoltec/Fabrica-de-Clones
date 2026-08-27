-- 0012 — usage_ledger_entry, append-only (P6.01).
--
-- usage-ledger.md §1, §3, §5. database-schema.md §3.5. ADR-0018.
--
-- `remaining_minutes` is never a stored field (FR-UC05): this table is the
-- sole source of consumption truth. Balance is a fold, computed elsewhere
-- (see `src/usage/balance.ts`), never cached here as an authoritative column.
--
-- `cycle_id`, `generation_attempt_id` and `reservation_id` are forward
-- references: `billing_cycle` (P6.06) and `usage_reservation` (P6.02) do not
-- exist yet in this migration, and `generation_attempt` belongs to a later
-- epic (P8/P11, out of scope here per epic P6 NG3). They are plain `uuid`
-- columns here; the FK constraints that can be added are added by the
-- migrations that introduce the referenced tables (0013, 0015).

CREATE TYPE usage_entry_type AS ENUM ('reserve', 'commit', 'release', 'adjustment');
CREATE TYPE usage_entry_direction AS ENUM ('debit', 'credit');

CREATE TABLE usage_ledger_entry (
  id                    uuid PRIMARY KEY,
  tenant_id             uuid NOT NULL REFERENCES tenant(id),
  -- Forward reference to billing_cycle (P6.06); FK added in 0015.
  cycle_id              uuid NOT NULL,
  entry_type            usage_entry_type NOT NULL,
  -- usage-ledger.md §3 — "always positive magnitude"; direction carries sign.
  seconds               integer NOT NULL CHECK (seconds > 0),
  direction             usage_entry_direction NOT NULL,
  -- Forward reference to generation_attempt (P8/P11 — out of scope, NG3).
  -- Set on commit, and on the release that settles the matching reservation.
  generation_attempt_id uuid,
  -- Forward reference to usage_reservation (P6.02); FK added in 0013.
  reservation_id        uuid,
  -- Adjustment idempotency key (usage-ledger.md §5 — "Idempotency-Key header").
  -- Self-contained here rather than a shared idempotency_key table, which is
  -- cross-cutting infrastructure outside this epic's scope.
  idempotency_key       text,
  -- Machine-readable, e.g. render_completed, provider_timeout, operator_goodwill.
  reason_code           text NOT NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  created_by            text NOT NULL,
  CHECK (idempotency_key IS NULL OR idempotency_key ~ '^[0-9a-f]{64}$')
);

-- The decisive constraint (ADR-0018): a retry storm, duplicate webhook or
-- replayed message cannot produce a second charge for the same attempt.
CREATE UNIQUE INDEX usage_commit_once
  ON usage_ledger_entry (tenant_id, generation_attempt_id)
  WHERE entry_type = 'commit';

-- Adjustment idempotency (usage-ledger.md §5).
CREATE UNIQUE INDEX usage_adjustment_idempotency_once
  ON usage_ledger_entry (tenant_id, idempotency_key)
  WHERE entry_type = 'adjustment' AND idempotency_key IS NOT NULL;

-- migrations.md §2.4 — (tenant_id, hot column) composite indexes.
CREATE INDEX usage_ledger_entry_tenant_cycle_idx ON usage_ledger_entry (tenant_id, cycle_id);
CREATE INDEX usage_ledger_entry_attempt_idx
  ON usage_ledger_entry (tenant_id, generation_attempt_id)
  WHERE generation_attempt_id IS NOT NULL;
CREATE INDEX usage_ledger_entry_reservation_idx
  ON usage_ledger_entry (tenant_id, reservation_id)
  WHERE reservation_id IS NOT NULL;

ALTER TABLE usage_ledger_entry ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_ledger_entry FORCE ROW LEVEL SECURITY;

CREATE POLICY usage_ledger_entry_tenant_isolation ON usage_ledger_entry
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

-- FF-11 / P6.01 AC-2 — append-only enforced by the DATABASE. Withholding the
-- privilege is the primitive; the trigger is defence in depth (same pattern
-- as audit_record, 0003).
GRANT SELECT, INSERT ON usage_ledger_entry TO vyra_app;
REVOKE UPDATE, DELETE ON usage_ledger_entry FROM vyra_app;

CREATE FUNCTION usage_ledger_entry_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'usage_ledger_entry is append-only (FF-11); % is rejected', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER usage_ledger_entry_no_update
  BEFORE UPDATE OR DELETE ON usage_ledger_entry
  FOR EACH ROW EXECUTE FUNCTION usage_ledger_entry_append_only();
