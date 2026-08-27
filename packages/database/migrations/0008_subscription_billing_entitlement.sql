-- 0008 — subscription, billing_cycle and entitlement (P6.06, closing P6.01/
-- P6.02's forward references to billing_cycle).
--
-- prd.md §8.6 (FR-BL01..FR-BL05). domain-model.md §10. ADR-0029.
-- module 17 (`subscription`) and module 16 (`plans`) invariants:
-- "no gateway integration exists" and "entitlement is derived, never
-- hand-edited".

CREATE TYPE subscription_status AS ENUM ('active', 'suspended', 'cancelled');
CREATE TYPE payment_status AS ENUM ('pending', 'paid', 'overdue', 'suspended');
CREATE TYPE billing_cycle_status AS ENUM ('active', 'closed');

-- ── subscription — client-owned ─────────────────────────────────────────────
CREATE TABLE subscription (
  id                       uuid PRIMARY KEY,
  tenant_id                uuid NOT NULL REFERENCES tenant(id),
  plan_id                  uuid NOT NULL REFERENCES plan(id),
  status                   subscription_status NOT NULL DEFAULT 'active',
  -- FR-BL03 — recorded manually by an administrator; no gateway sets this.
  payment_status           payment_status NOT NULL DEFAULT 'pending',
  -- Enterprise custom capacity override (OQ-P6-01); NULL for MVP fixed plans.
  custom_minutes_per_cycle integer,
  -- FR-BL02 — external/manual payment metadata. Never a gateway credential:
  -- this is a free-text reference the admin records (e.g. an invoice number).
  external_payment_ref     text,
  notes                    text,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  CHECK (custom_minutes_per_cycle IS NULL OR custom_minutes_per_cycle > 0)
);

-- One subscription per tenant is application policy (architecture.md §5.3
-- pattern), not a schema constraint — the schema models 1..n so the limit
-- can be lifted without a destructive migration.
CREATE INDEX subscription_tenant_idx ON subscription (tenant_id);

ALTER TABLE subscription ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription FORCE ROW LEVEL SECURITY;
CREATE POLICY subscription_tenant_isolation ON subscription
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON subscription TO vyra_app;

-- ── billing_cycle — client-owned ────────────────────────────────────────────
CREATE TABLE billing_cycle (
  id              uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL REFERENCES tenant(id),
  subscription_id uuid NOT NULL REFERENCES subscription(id),
  cycle_start     timestamptz NOT NULL,
  cycle_end       timestamptz NOT NULL,
  status          billing_cycle_status NOT NULL DEFAULT 'active',
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (cycle_end > cycle_start),
  UNIQUE (subscription_id, cycle_start)
);

CREATE INDEX billing_cycle_tenant_idx ON billing_cycle (tenant_id, subscription_id);
CREATE INDEX billing_cycle_tenant_active_idx
  ON billing_cycle (tenant_id, status)
  WHERE status = 'active';

ALTER TABLE billing_cycle ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_cycle FORCE ROW LEVEL SECURITY;
CREATE POLICY billing_cycle_tenant_isolation ON billing_cycle
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON billing_cycle TO vyra_app;

-- ── entitlement — client-owned, derived, never hand-edited ─────────────────
--
-- P6.05 AC-2 — "no directly writable entitlement field": there is no UPDATE
-- grant, so the only way a row exists is through the derivation function
-- (`src/subscription/operations.ts#deriveEntitlement`), which only INSERTs.
-- One entitlement row per (tenant_id, cycle_id): a plan change mid-cycle
-- does not rewrite the current cycle's row (`usage-ledger.md` §6); it takes
-- effect at the next cycle boundary (P6.05 AC-4), which gets its own row
-- against its own `cycle_id`.
CREATE TABLE entitlement (
  id                  uuid PRIMARY KEY,
  tenant_id           uuid NOT NULL REFERENCES tenant(id),
  subscription_id     uuid NOT NULL REFERENCES subscription(id),
  cycle_id            uuid NOT NULL REFERENCES billing_cycle(id),
  entitlement_seconds integer NOT NULL CHECK (entitlement_seconds > 0),
  -- e.g. 'plan:growth', 'plan-change', 'cycle-rollover'.
  source              text NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, cycle_id)
);

CREATE INDEX entitlement_tenant_subscription_idx ON entitlement (tenant_id, subscription_id);

ALTER TABLE entitlement ENABLE ROW LEVEL SECURITY;
ALTER TABLE entitlement FORCE ROW LEVEL SECURITY;
CREATE POLICY entitlement_tenant_isolation ON entitlement
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

-- No UPDATE, no DELETE: AC-2's "no directly writable entitlement field" is
-- enforced by withholding the grant, the same primitive audit_record and the
-- two FF-11 ledgers use.
GRANT SELECT, INSERT ON entitlement TO vyra_app;

-- ── close the forward references from 0004/0005 now that billing_cycle exists ──
ALTER TABLE usage_ledger_entry
  ADD CONSTRAINT usage_ledger_entry_cycle_id_fkey
  FOREIGN KEY (cycle_id) REFERENCES billing_cycle(id);

ALTER TABLE usage_reservation
  ADD CONSTRAINT usage_reservation_cycle_id_fkey
  FOREIGN KEY (cycle_id) REFERENCES billing_cycle(id);
