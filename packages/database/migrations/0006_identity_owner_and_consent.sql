-- 0006 — identity_owner and consent (P5.01, P5.02).
--
-- database-schema.md §3.2. `identity_owner` is the person who owns the face
-- and voice being cloned — modelled distinctly from the portal user
-- (prd.md §3.1) even though `identity_owner_grant` (migration 0004, P3.06
-- AC-5) already carries the *authorization* to act as one. This migration
-- adds the *entity* consent references: `consent.identity_owner_id` points
-- here, never at `user` or `membership`.
--
-- `consent` is client-owned and versioned by insertion (P5.01 AC-2): a
-- change never mutates `scope`, `prohibited_uses`, `valid_from`,
-- `valid_until`, `consent_version`, `evidence_ref`, `granted_at` or
-- `granted_by` of an existing row. Only `revoked_at`, `revocation_reason`
-- and `propagation_state` are ever updated in place, and only once
-- (I-GV3 — revocation is irreversible; re-enabling requires a new row).

CREATE TYPE consent_propagation_state AS ENUM ('pending', 'succeeded', 'failed');

-- ── identity_owner — client-owned (database-schema.md §3.2) ────────────────
CREATE TABLE identity_owner (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenant(id),
  full_name   text NOT NULL,
  contact_ref text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX identity_owner_tenant_idx ON identity_owner (tenant_id);

ALTER TABLE identity_owner ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity_owner FORCE ROW LEVEL SECURITY;

CREATE POLICY identity_owner_tenant_isolation ON identity_owner
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON identity_owner TO vyra_app;

-- ── consent — client-owned, versioned by insertion (P5.01) ─────────────────
CREATE TABLE consent (
  id                 uuid PRIMARY KEY,
  tenant_id          uuid NOT NULL REFERENCES tenant(id),
  identity_owner_id  uuid NOT NULL REFERENCES identity_owner(id),
  -- FR-ID02 — authorized scope and prohibited uses. Shape is an application
  -- concern (packages/contracts); the column is jsonb per database-schema.md.
  scope              jsonb NOT NULL,
  prohibited_uses    jsonb NOT NULL DEFAULT '[]'::jsonb,
  consent_version    integer NOT NULL,
  evidence_ref       text NOT NULL,
  valid_from         timestamptz NOT NULL,
  valid_until        timestamptz,
  granted_at         timestamptz NOT NULL DEFAULT now(),
  granted_by         uuid NOT NULL REFERENCES "user"(id),
  revoked_at         timestamptz,
  revocation_reason  text,
  -- NULL until revoked_at is set; P5.06 AC-3 requires the pending/succeeded/
  -- failed distinction to be readable, never defaulted to "succeeded".
  propagation_state  consent_propagation_state,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT consent_revocation_fields_consistent CHECK (
    (revoked_at IS NULL AND revocation_reason IS NULL AND propagation_state IS NULL) OR
    (revoked_at IS NOT NULL AND revocation_reason IS NOT NULL AND propagation_state IS NOT NULL)
  ),
  CONSTRAINT consent_validity_window_ordered CHECK (valid_until IS NULL OR valid_until > valid_from),
  UNIQUE (tenant_id, identity_owner_id, consent_version)
);

-- migrations.md §2.4 — composite index leading with tenant_id for the hot
-- "current/active version for this owner" lookup.
CREATE INDEX consent_tenant_owner_idx ON consent (tenant_id, identity_owner_id, consent_version DESC);

ALTER TABLE consent ENABLE ROW LEVEL SECURITY;
ALTER TABLE consent FORCE ROW LEVEL SECURITY;

CREATE POLICY consent_tenant_isolation ON consent
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON consent TO vyra_app;

-- P5.01 AC-2 — a change is a new row, never a mutation of the versioned
-- facts. The database enforces the immutable half mechanically: the trigger
-- rejects any UPDATE that touches a column other than the three revocation
-- fields, so "insert a new version instead of mutating" is a checked
-- property of the table, not merely of the repository's method set.
CREATE FUNCTION consent_versioned_fields_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.tenant_id          IS DISTINCT FROM OLD.tenant_id OR
     NEW.identity_owner_id  IS DISTINCT FROM OLD.identity_owner_id OR
     NEW.scope              IS DISTINCT FROM OLD.scope OR
     NEW.prohibited_uses    IS DISTINCT FROM OLD.prohibited_uses OR
     NEW.consent_version    IS DISTINCT FROM OLD.consent_version OR
     NEW.evidence_ref       IS DISTINCT FROM OLD.evidence_ref OR
     NEW.valid_from         IS DISTINCT FROM OLD.valid_from OR
     NEW.valid_until        IS DISTINCT FROM OLD.valid_until OR
     NEW.granted_at         IS DISTINCT FROM OLD.granted_at OR
     NEW.granted_by         IS DISTINCT FROM OLD.granted_by THEN
    RAISE EXCEPTION 'consent versioned fields are immutable (P5.01 AC-2); insert a new consent_version instead'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
    RAISE EXCEPTION 'consent revocation is irreversible (I-GV3)'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER consent_versioned_fields_immutable
  BEFORE UPDATE ON consent
  FOR EACH ROW EXECUTE FUNCTION consent_versioned_fields_immutable();
