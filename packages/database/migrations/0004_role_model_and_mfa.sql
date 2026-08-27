-- 0004 — the canonical role model and MFA/session columns (P3.06, P3.03, P3.02).
--
-- prd.md §3.1 and security-architecture.md §2 fix eight actors: the tenant
-- portal user, the identity owner (a distinct grant — P3.06 AC-5), and six
-- internal roles (SUPER_ADMIN, ADMIN, OPERATIONS_MANAGER, CONTENT_STRATEGIST,
-- QA_REVIEWER, PUBLISHER). P2.03's `membership_role` enum ('owner', 'admin',
-- 'member') predates this epic and names none of them; no row exists yet
-- (pre-launch), so it is replaced outright rather than migrated in place.

-- ── internal roles — platform-wide, held directly by `user` ────────────────
CREATE TYPE internal_role AS ENUM (
  'SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER'
);

ALTER TABLE "user" ADD COLUMN internal_role internal_role;

-- An internal role is meaningful only for an internal user, and every
-- internal user must carry one: RBAC guards (P3.06 AC-2) key off this column
-- directly, so a `type = 'internal'` row with no role would be unauthorizable
-- by construction rather than by omission.
ALTER TABLE "user" ADD CONSTRAINT user_internal_role_matches_type CHECK (
  (type = 'internal' AND internal_role IS NOT NULL) OR
  (type = 'portal' AND internal_role IS NULL)
);

-- ── TOTP replay tracking (P3.03 AC-3) ───────────────────────────────────────
-- The last HOTP counter (RFC 6238 step index) a code was accepted at. A
-- resubmitted code whose step is not strictly greater than this is rejected
-- even though it remains numerically valid for the rest of its 30s window.
ALTER TABLE "user" ADD COLUMN mfa_last_used_step bigint;

-- ── portal-scoped tenant role (P3.06) ───────────────────────────────────────
-- Single value today (brief §7 / P2.03: "the MVP limit stays a policy, not
-- schema" — NG2 of epic P3 keeps it that way). identity_owner is deliberately
-- NOT a value of this enum: P3.06 AC-5 requires it modelled as a distinct
-- grant, not folded into the same role slot as portal_user, so the same human
-- can hold one, the other, or both without the two capability sets merging.
CREATE TYPE portal_role AS ENUM ('portal_user');

-- migrations.md §3 expand/contract, run within one migration because no row
-- exists yet in this pre-launch schema (P2.03's role enum never shipped a
-- consumer) — there is no live traffic for a multi-deploy window to protect.
-- expand
ALTER TABLE membership ADD COLUMN portal_role_new portal_role;
-- backfill
UPDATE membership SET portal_role_new = 'portal_user';
-- vyra:expand-contract step=contract
ALTER TABLE membership ALTER COLUMN portal_role_new SET NOT NULL;
-- vyra:expand-contract step=contract
ALTER TABLE membership DROP COLUMN role;
ALTER TABLE membership RENAME COLUMN portal_role_new TO role;
-- vyra:expand-contract step=contract
DROP TYPE membership_role;

-- ── identity_owner — a distinct tenant-scoped grant (P3.06 AC-5) ───────────
-- Client-owned: tenant_id is NOT NULL, so it takes the default FF-01 policy
-- (database-schema.md §2), no allowlist entry needed.
CREATE TABLE identity_owner_grant (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenant(id),
  user_id     uuid NOT NULL REFERENCES "user"(id),
  granted_at  timestamptz NOT NULL DEFAULT now(),
  granted_by  uuid REFERENCES "user"(id),
  revoked_at  timestamptz,
  UNIQUE (tenant_id, user_id)
);

CREATE INDEX identity_owner_grant_tenant_user_idx ON identity_owner_grant (tenant_id, user_id);
CREATE INDEX identity_owner_grant_active_idx ON identity_owner_grant (tenant_id) WHERE revoked_at IS NULL;

ALTER TABLE identity_owner_grant ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity_owner_grant FORCE ROW LEVEL SECURITY;

CREATE POLICY identity_owner_grant_tenant_isolation ON identity_owner_grant
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON identity_owner_grant TO vyra_app;

-- ── session MFA gate (P3.02, P3.03) ─────────────────────────────────────────
-- `true` — no further verification needed for this session (the default: a
-- session for a user with no MFA requirement is fully active from creation).
-- The application sets it `false` at login for a user who is MFA-enrolled (a
-- challenge is pending) or who holds an MFA-mandatory role and has not yet
-- enrolled (security-architecture.md §1.1, I-ID2). Every route but the MFA
-- enrol/confirm/challenge/logout routes requires this to be true.
ALTER TABLE session ADD COLUMN mfa_verified boolean NOT NULL DEFAULT true;
