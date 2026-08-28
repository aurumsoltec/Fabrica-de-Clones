-- 0030 — provider_operational_snapshot (P15.18, ADR-0036).
--
-- `GET /control/provider-health` and `GET /control/provider-balance`
-- (`api-contracts.md` §5) were contracted with no backing data source
-- anywhere in the codebase: no table, no adapter, no worker tracks a
-- provider's health or account balance. This is a GENERIC, non-vendor-
-- specific projection — one row per platform provider, never secret-
-- shaped (no credential value is ever stored here, only its resolution
-- state).
--
-- Platform-owned (like `plan`): these are platform integrations
-- (HeyGen/ElevenLabs/LLM), never a tenant-owned resource, so no tenant_id,
-- no RLS (database-schema.md §2's platform-owned convention).

CREATE TABLE provider_operational_snapshot (
  id                uuid PRIMARY KEY,
  provider          text NOT NULL,
  -- 'mock' | 'live' — copied from the running process's PROVIDER_MODE at
  -- observation time (packages/config), a real, already-existing signal.
  provider_mode     text NOT NULL,
  -- Derived from provider_mode, never a fabricated 'healthy': 'mock' when
  -- the deployment runs against fixtures, 'unknown' in live mode until a
  -- real per-vendor health-check capability exists (ADR-0036, disclosed).
  status            text NOT NULL,
  observed_at       timestamptz NOT NULL DEFAULT now(),
  -- GATE-COST01-style convention — NULL is a legitimate, declared state,
  -- always paired with a reason; never a fabricated balance.
  balance_micros    bigint,
  balance_currency  text,
  balance_reason    text,
  -- What this snapshot actually checked, e.g. 'provider_mode' — never
  -- implies a capability that was not actually exercised.
  capability_note   text NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT provider_operational_snapshot_provider_len CHECK (char_length(provider) > 0),
  CONSTRAINT provider_operational_snapshot_mode CHECK (provider_mode IN ('mock', 'live')),
  CONSTRAINT provider_operational_snapshot_currency_len
    CHECK (balance_currency IS NULL OR char_length(balance_currency) = 3),
  CONSTRAINT provider_operational_snapshot_balance_non_negative
    CHECK (balance_micros IS NULL OR balance_micros >= 0),
  CONSTRAINT provider_operational_snapshot_balance_has_currency
    CHECK (balance_micros IS NULL OR balance_currency IS NOT NULL),
  CONSTRAINT provider_operational_snapshot_null_balance_has_reason
    CHECK (balance_micros IS NOT NULL OR balance_reason IS NOT NULL)
);

CREATE UNIQUE INDEX provider_operational_snapshot_provider_key
  ON provider_operational_snapshot (provider);

GRANT SELECT, INSERT, UPDATE ON provider_operational_snapshot TO vyra_app;
