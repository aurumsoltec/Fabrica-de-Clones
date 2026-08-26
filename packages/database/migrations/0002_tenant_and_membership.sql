-- 0002 — tenant and membership (P2.03).
--
-- database-schema.md §3.1. `tenant` is platform-owned per §2 (no tenant_id, no
-- RLS). `membership` is client-owned, so migrations.md §2 requires tenant_id,
-- ENABLE + FORCE RLS, the isolation policy, the composite index and the grants
-- in this same migration.

CREATE TYPE tenant_status AS ENUM ('active', 'suspended', 'closed');
CREATE TYPE membership_role AS ENUM ('owner', 'admin', 'member');

-- ── tenant — platform-owned (database-schema.md §2) ────────────────────────
CREATE TABLE tenant (
  id         uuid PRIMARY KEY,
  name       text NOT NULL,
  slug       text NOT NULL UNIQUE,
  status     tenant_status NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Platform-owned: readable by the app role, never written by it directly.
GRANT SELECT ON tenant TO vyra_app;

-- ── membership — client-owned (migrations.md §2) ───────────────────────────
CREATE TABLE membership (
  id         uuid PRIMARY KEY,
  tenant_id  uuid NOT NULL REFERENCES tenant(id),
  user_id    uuid NOT NULL,
  role       membership_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id)
);

-- migrations.md §2.4 — the (tenant_id, ...) composite index for the hot path.
CREATE INDEX membership_tenant_user_idx ON membership (tenant_id, user_id);

ALTER TABLE membership ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership FORCE ROW LEVEL SECURITY;

-- P2.05 AC-3 requires zero rows — not an error — when the GUC is unset.
-- current_setting(..., true) returns '' when missing; NULLIF makes the cast
-- yield NULL, so the predicate is false and the row is invisible. The bare
-- current_setting(...) form shown in §2 raises 22P02 instead, which fails
-- closed but is not "zero rows". §2.1 already uses the missing-ok form.
CREATE POLICY membership_tenant_isolation ON membership
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON membership TO vyra_app;
