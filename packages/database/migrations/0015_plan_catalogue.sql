-- 0015 — plan catalogue, platform-owned (P6.05).
--
-- domain-model.md §10. prd.md FR-UC02. database-schema.md §2 already lists
-- `plan` as platform-owned (no tenant_id, no RLS) — `src/fitness/ff-01.ts`
-- already carries the allowlist entry.
--
-- Quantities are configuration, not architectural constants (ASM-P6-01,
-- FR-UC08): `minutes_per_cycle` and `minimum_billable_seconds` are columns,
-- not code. `minutes_per_cycle IS NULL` models Enterprise's custom capacity
-- (OQ-P6-01); the concrete quantity for a given tenant is the subscription's
-- `custom_minutes_per_cycle` override (0016).

CREATE TABLE plan (
  id                       uuid PRIMARY KEY,
  code                     text NOT NULL UNIQUE,
  name                     text NOT NULL,
  -- NULL = custom (Enterprise); otherwise the fixed monthly minutes.
  minutes_per_cycle        integer,
  -- FR-UC08 — configuration per plan, defaults to 60s but is never a constant.
  minimum_billable_seconds integer NOT NULL DEFAULT 60,
  features                 jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  CHECK (minutes_per_cycle IS NULL OR minutes_per_cycle > 0),
  CHECK (minimum_billable_seconds > 0)
);

-- Platform-owned: readable by the app role, never written by it directly
-- (same shape as `tenant`, 0002). Plan changes are an administrative/
-- migration concern, not a client-facing write path.
GRANT SELECT ON plan TO vyra_app;

-- FR-UC02 — the four MVP plans. Reference/catalogue data, not a backfill;
-- seeded here rather than by a separate migration because a plan row with no
-- catalogue entry is not a valid intermediate state for this table.
INSERT INTO plan (id, code, name, minutes_per_cycle, minimum_billable_seconds) VALUES
  ('00000000-0000-0000-0000-000000000e01', 'essential',  'Essential',  15, 60),
  ('00000000-0000-0000-0000-000000000e02', 'growth',     'Growth',     30, 60),
  ('00000000-0000-0000-0000-000000000e03', 'scale',      'Scale',      60, 60),
  ('00000000-0000-0000-0000-000000000e04', 'enterprise', 'Enterprise', NULL, 60);
