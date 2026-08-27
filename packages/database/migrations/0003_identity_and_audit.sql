-- 0003 — user, session and audit_record (P2.04, P2.05, P2.07).
--
-- database-schema.md §3.1 and §2.1. Three tenancy classifications appear here:
--   `user`          platform-owned (§2): no tenant_id, no RLS
--   `session`       nullable tenant_id (§2.1, ACR-002)
--   `audit_record`  nullable tenant_id (§2.1), append-only (FF-11)

CREATE TYPE user_status AS ENUM ('active', 'suspended', 'locked', 'closed');
CREATE TYPE user_type   AS ENUM ('portal', 'internal');

-- ── user — platform-owned (§2): no tenant_id, no RLS ───────────────────────
CREATE TABLE "user" (
  id                   uuid PRIMARY KEY,
  email                citext NOT NULL UNIQUE,
  -- P2.04 AC-1: a hash column only. There is deliberately no plaintext and no
  -- reversible field: an encrypted password column would be a decryptable
  -- password column, which is what Argon2id exists to avoid.
  password_hash        text NOT NULL,
  status               user_status NOT NULL DEFAULT 'active',
  type                 user_type   NOT NULL DEFAULT 'portal',
  mfa_enrolled         boolean NOT NULL DEFAULT false,
  -- Encrypted at rest; the column name states it so a plaintext write is a
  -- visible defect rather than an invisible one.
  mfa_secret_encrypted bytea,
  failed_attempts      integer NOT NULL DEFAULT 0,
  locked_until         timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE ON "user" TO vyra_app;

-- ── session — nullable tenant_id (§2.1, ACR-002) ───────────────────────────
CREATE TABLE session (
  id            text PRIMARY KEY,          -- SHA-256 of the raw token (§3.1)
  user_id       uuid NOT NULL REFERENCES "user"(id),
  -- NULL until a tenant is selected, and permanently NULL for internal staff.
  -- Sanctioned by database-schema.md §2.1 (ACR-002).
  tenant_id     uuid REFERENCES tenant(id),
  issued_at     timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  revoked_at    timestamptz,
  ip            inet,
  user_agent    text,
  last_seen_at  timestamptz NOT NULL DEFAULT now()
);

-- §3.1 — partial index over live sessions only.
CREATE INDEX session_user_active_idx ON session (user_id) WHERE revoked_at IS NULL;
CREATE INDEX session_tenant_idx ON session (tenant_id, user_id);

ALTER TABLE session ENABLE ROW LEVEL SECURITY;
ALTER TABLE session FORCE ROW LEVEL SECURITY;

-- §2.1 policy shape: tenant rows for the tenant, platform rows only for code
-- paths that have already passed an internal-role check and set vyra.scope.
CREATE POLICY session_isolation ON session
  USING (
    tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid
    OR (tenant_id IS NULL AND current_setting('vyra.scope', true) = 'platform')
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid
    OR (tenant_id IS NULL AND current_setting('vyra.scope', true) = 'platform')
  );

-- session is mutable by design: revocation and last_seen_at. FF-11 append-only
-- covers the two ledger-shaped tables only (§2.1).
GRANT SELECT, INSERT, UPDATE ON session TO vyra_app;

-- ── audit_record — nullable tenant_id (§2.1), append-only (FF-11) ──────────
CREATE TABLE audit_record (
  id                 uuid PRIMARY KEY,
  tenant_id          uuid REFERENCES tenant(id),   -- NULL = platform action
  actor_user_id      uuid REFERENCES "user"(id),
  actor_type         user_type NOT NULL,
  action             text NOT NULL,
  subject_type       text NOT NULL,
  subject_id         text NOT NULL,
  occurred_at        timestamptz NOT NULL DEFAULT now(),
  correlation_id     text,
  -- P2.07 AC-1 — "the versions active at the time": an audit row must remain
  -- interpretable after the referenced entities have moved on.
  subject_version    integer,
  policy_version     text,
  metadata           jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- P2.07 AC-4 — the five-year retention column shape. Enforcement is P16.04
  -- (OQ-P2-01); only the shape is fixed here.
  retain_until       timestamptz NOT NULL DEFAULT (now() + interval '5 years')
);

CREATE INDEX audit_record_tenant_time_idx ON audit_record (tenant_id, occurred_at DESC);
CREATE INDEX audit_record_subject_idx ON audit_record (subject_type, subject_id);

ALTER TABLE audit_record ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_record FORCE ROW LEVEL SECURITY;

CREATE POLICY audit_record_isolation ON audit_record
  USING (
    tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid
    OR (tenant_id IS NULL AND current_setting('vyra.scope', true) = 'platform')
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid
    OR (tenant_id IS NULL AND current_setting('vyra.scope', true) = 'platform')
  );

-- FF-11 / P2.07 AC-2 — append-only enforced by the DATABASE, not by discipline.
-- Withholding the privilege is the primitive; the trigger is defence in depth
-- for any role that acquires it later.
GRANT SELECT, INSERT ON audit_record TO vyra_app;
REVOKE UPDATE, DELETE ON audit_record FROM vyra_app;

CREATE FUNCTION audit_record_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_record is append-only (FF-11); % is rejected', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER audit_record_no_update
  BEFORE UPDATE OR DELETE ON audit_record
  FOR EACH ROW EXECUTE FUNCTION audit_record_append_only();
