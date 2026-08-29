-- 0032 — provider_operational_snapshot gains balance_kind (P16.05 AC-2).
--
-- `provider-cost-ledger.md` §5 / GATE-HG03: "Web/Studio credits and API
-- credits are tracked as distinct balance kinds and never summed." The
-- P15.18 shape (migration 0030) had one balance per provider; P16.05 widens
-- it to one row per (provider, balance_kind) so the two kinds can never be
-- collapsed into a single number, in the schema, not only in application
-- code.

ALTER TABLE provider_operational_snapshot
  ADD COLUMN balance_kind text NOT NULL DEFAULT 'unspecified';

-- The default above exists only to satisfy the NOT NULL constraint on the
-- P15.18 rows already in place; every row P16.05 writes going forward names
-- a real kind explicitly (application code never relies on the default).
ALTER TABLE provider_operational_snapshot ALTER COLUMN balance_kind DROP DEFAULT;

ALTER TABLE provider_operational_snapshot
  ADD CONSTRAINT provider_operational_snapshot_balance_kind_check
  CHECK (balance_kind IN ('unspecified', 'web_studio', 'api'));

-- migrations.md §3 — the old single-column unique index is superseded by the
-- (provider, balance_kind) index immediately below in the same migration;
-- nothing depends on the old index's name, and no application code queries
-- it directly (only the constraint it enforced), so expand/backfill/dual/
-- verify collapse to this one contract step.
-- vyra:expand-contract step=contract
DROP INDEX provider_operational_snapshot_provider_key;

CREATE UNIQUE INDEX provider_operational_snapshot_provider_kind_key
  ON provider_operational_snapshot (provider, balance_kind);

-- P16.05 AC-3/AC-4 — the low-balance threshold this provider+kind is
-- evaluated against, and whether the last sync observed it depleted.
-- Configuration per provider (per-environment, not a literal), stored
-- alongside the observation so the alarm/notification path reads one row
-- rather than joining back to config at alert time.
ALTER TABLE provider_operational_snapshot
  ADD COLUMN low_balance_threshold_micros bigint,
  ADD COLUMN depleted boolean NOT NULL DEFAULT false;

ALTER TABLE provider_operational_snapshot
  ADD CONSTRAINT provider_operational_snapshot_threshold_non_negative
  CHECK (low_balance_threshold_micros IS NULL OR low_balance_threshold_micros >= 0);

-- P16.05 / OQ-P16-05 — `provider-cost-ledger.md` §5's depleted-balance ->
-- BLOCKED (T22) path needs its own reason code, distinct from every
-- existing T22 cause (migration 0020's `content_item_blocked_reason`).
-- Purely additive (a new enum label, never a narrowing or a drop) — no
-- existing row or query can lose data from it.
-- vyra:expand-contract step=expand
ALTER TYPE content_item_blocked_reason ADD VALUE 'provider_balance_depleted';
