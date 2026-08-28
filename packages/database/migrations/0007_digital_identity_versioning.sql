-- 0007 — digital_identity and identity_version (P5.03).
--
-- database-schema.md §3.2, domain-model.md §2. Identity is a composite of
-- independently versioned elements (FR-ID01); I-DI1 requires exactly one
-- active version per element at any instant, enforced here in the database
-- via an EXCLUDE constraint rather than application-side locking, per
-- database-schema.md §3.2's explicit instruction.

-- btree_gist supplies the `=` operator class GiST needs for the non-range
-- columns (digital_identity_id, element) inside the EXCLUDE constraint below.
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TYPE digital_identity_status AS ENUM ('active', 'archived');
CREATE TYPE identity_element AS ENUM ('visual', 'voice', 'knowledge', 'brand', 'behavioral');

-- ── digital_identity — client-owned (database-schema.md §3.2) ──────────────
-- One tenant ↔ one client in MVP (architecture.md §4, module 3's invariant),
-- so `digital_identity` is at most one row per tenant. UNIQUE both records
-- that and lets the repository upsert with `ON CONFLICT (tenant_id)`.
CREATE TABLE digital_identity (
  id         uuid PRIMARY KEY,
  tenant_id  uuid NOT NULL UNIQUE REFERENCES tenant(id),
  status     digital_identity_status NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE digital_identity ENABLE ROW LEVEL SECURITY;
ALTER TABLE digital_identity FORCE ROW LEVEL SECURITY;

CREATE POLICY digital_identity_tenant_isolation ON digital_identity
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON digital_identity TO vyra_app;

-- ── identity_version — client-owned, exclusion-constrained (P5.03 AC-3/AC-4) ──
CREATE TABLE identity_version (
  id                  uuid PRIMARY KEY,
  tenant_id           uuid NOT NULL REFERENCES tenant(id),
  digital_identity_id uuid NOT NULL REFERENCES digital_identity(id),
  element             identity_element NOT NULL,
  version_number      integer NOT NULL,
  payload             jsonb NOT NULL,
  active_from         timestamptz NOT NULL,
  -- NULL = still active. tstzrange(active_from, NULL) is unbounded above, so
  -- two such rows for the same (digital_identity_id, element) always overlap
  -- and the EXCLUDE constraint below rejects the second (I-DI1).
  active_to           timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT identity_version_window_ordered CHECK (active_to IS NULL OR active_to > active_from),
  UNIQUE (digital_identity_id, element, version_number),
  -- database-schema.md §3.2 — the EXCLUDE constraint that enforces I-DI1 in
  -- the database rather than in application code.
  EXCLUDE USING gist (
    digital_identity_id WITH =,
    element WITH =,
    tstzrange(active_from, active_to) WITH &&
  )
);

CREATE INDEX identity_version_tenant_digital_identity_idx
  ON identity_version (tenant_id, digital_identity_id, element);

ALTER TABLE identity_version ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity_version FORCE ROW LEVEL SECURITY;

CREATE POLICY identity_version_tenant_isolation ON identity_version
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON identity_version TO vyra_app;

-- P5.03 AC-3 — superseding an element version never rewrites or deletes the
-- prior one. Only `active_to` may ever move, from NULL to a value, exactly
-- once — this is how "supersede" is expressed (close the old row's window),
-- never a payload rewrite.
CREATE FUNCTION identity_version_payload_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.tenant_id           IS DISTINCT FROM OLD.tenant_id OR
     NEW.digital_identity_id IS DISTINCT FROM OLD.digital_identity_id OR
     NEW.element             IS DISTINCT FROM OLD.element OR
     NEW.version_number      IS DISTINCT FROM OLD.version_number OR
     NEW.payload             IS DISTINCT FROM OLD.payload OR
     NEW.active_from         IS DISTINCT FROM OLD.active_from THEN
    RAISE EXCEPTION 'identity_version payload and identity are immutable (P5.03 AC-3); insert a new version instead'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.active_to IS NOT NULL AND NEW.active_to IS DISTINCT FROM OLD.active_to THEN
    RAISE EXCEPTION 'identity_version active_to may only be set once (P5.03 AC-3)'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER identity_version_payload_immutable
  BEFORE UPDATE ON identity_version
  FOR EACH ROW EXECUTE FUNCTION identity_version_payload_immutable();
