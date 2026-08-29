-- 0031 — retention mechanisms for every dataset in database-schema.md §5
-- (P16.04, FF-31, ASM-P16-02).
--
-- `vyra_app` never gains a new privilege here — every mutation this
-- migration enables is executed exclusively by `vyra_migrator`, the same
-- privileged role that owns every other piece of DDL, connecting for
-- scheduled maintenance rather than application traffic. FF-11 keeps
-- checking `vyra_app` specifically, and stays green after every retention
-- run because `vyra_app`'s grants are untouched below.

-- `vyra_migrator` is the schema's DDL owner in the real deployment (it
-- creates every table), so it always has implicit schema access there. In
-- this migration's own test harness (and potentially in a deployment where
-- the connecting superuser, not `vyra_migrator` itself, ran the earlier
-- migrations) `vyra_migrator` may never have been granted `USAGE` — explicit
-- here so the retention grants below are reachable regardless of who ran
-- migration 0001.
GRANT USAGE ON SCHEMA public TO vyra_migrator;

-- ── audit_record (5 years) ──────────────────────────────────────────────
--
-- `audit_record_no_update` (migration 0003) rejects every UPDATE/DELETE
-- unconditionally, for every role — the point of the table. Retention still
-- needs exactly one sanctioned way past it: a session-local flag, set only
-- by the retention job's own transaction, mirroring the `vyra.scope =
-- 'platform'` pattern the RLS policy on this same table already uses. No
-- grant changes: `vyra_app` was never issued DELETE (migration 0003) and the
-- flag is not itself a privilege — a role still needs table-level DELETE to
-- reach the trigger at all, which only `vyra_migrator` (the table owner) has.
CREATE OR REPLACE FUNCTION audit_record_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('vyra.audit_retention', true) = 'true' THEN
    -- `NEW` is NULL for a DELETE (there is no new row); returning it from a
    -- `BEFORE DELETE FOR EACH ROW` trigger is not an error, but silently
    -- skips the delete instead of permitting it. `TG_OP` picks the value
    -- that actually lets each operation proceed.
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'audit_record is append-only (FF-11); % is rejected', TG_OP;
END;
$$;

CREATE INDEX audit_record_occurred_at_idx ON audit_record (occurred_at);
CREATE INDEX audit_record_retain_until_idx ON audit_record (retain_until);

-- `vyra_migrator` did not previously hold DML on any table it did not
-- itself create at DDL time — retention needs it explicitly, on exactly the
-- tables this migration's retention jobs touch, and nothing else.
GRANT SELECT, DELETE ON audit_record TO vyra_migrator;

-- ── performance_snapshot.raw_payload (13 months) ────────────────────────
--
-- I-PF2 keeps `raw_payload` NOT NULL until a row ages out of the
-- re-normalization window; retention is the one sanctioned exception,
-- executed only by `vyra_migrator` — `vyra_app` gets no UPDATE grant on this
-- table (migration 0027 already withholds it, unchanged here).
ALTER TABLE performance_snapshot ALTER COLUMN raw_payload DROP NOT NULL;

CREATE INDEX performance_snapshot_raw_payload_retention_idx
  ON performance_snapshot (captured_at) WHERE raw_payload IS NOT NULL;

GRANT SELECT, UPDATE ON performance_snapshot TO vyra_migrator;

-- The per-tenant sweep above needs the tenant id list itself.
GRANT SELECT ON tenant TO vyra_migrator;

-- ── webhook_event.payload (90 days) ──────────────────────────────────────
--
-- `vyra_app` already holds UPDATE on this table (migration 0019) for
-- `processed_at`, so the retention job may run as `vyra_app` here — no
-- privileged role required for this one dataset.
ALTER TABLE webhook_event ALTER COLUMN payload DROP NOT NULL;

CREATE INDEX webhook_event_payload_retention_idx
  ON webhook_event (received_at) WHERE payload IS NOT NULL;

-- ── domain_event published rows (30 days, outbox hygiene) ───────────────
--
-- `vyra_app` holds no DELETE on domain_event (migration 0017); the
-- retention job runs as `vyra_migrator`.
CREATE INDEX domain_event_published_retention_idx
  ON domain_event (published_at) WHERE published_at IS NOT NULL;

GRANT SELECT, DELETE ON domain_event TO vyra_migrator;

-- ── idempotency_key (expires_at) ─────────────────────────────────────────
--
-- `vyra_app` holds no DELETE on idempotency_key (migration 0018); the
-- retention job runs as `vyra_migrator`. `idempotency_key_expires_at_idx`
-- already exists (migration 0018, "P16.04 cleanup scans this").
GRANT SELECT, DELETE ON idempotency_key TO vyra_migrator;

-- ── knowledge_chunk of a revoked (closed) tenant ─────────────────────────
--
-- `vyra_app` already holds DELETE on knowledge_chunk (migration 0023), so
-- the offboarding sweep runs as `vyra_app`, scoped by tenant status.
CREATE INDEX tenant_status_closed_idx ON tenant (id) WHERE status = 'closed';
