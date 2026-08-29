-- 0033 — notification (P16.06, ADR-0027, database-schema.md §3.7).
--
-- Tenant-scoped: `database-schema.md` §3.7's `notification†` tuple. `kind`
-- is a closed enumeration — `prd.md` FR-NT01 names exactly eight triggers,
-- and §1's "enumerations are native ENUM types, not free text" convention
-- applies the same way it does to every other closed set in this schema.
-- `recipient_ref` is the portal/internal user the notification is for: the
-- MVP is in-app only (ADR-0027), so the recipient always resolves to a real
-- `"user"` row rather than an opaque external address an email vendor would
-- need.

CREATE TYPE notification_kind AS ENUM (
  'script_awaiting_approval',
  'video_awaiting_approval',
  'generation_failed',
  'content_published',
  'low_provider_balance',
  'social_integration_expiring',
  'voice_clone_ready',
  'digital_twin_active'
);

CREATE TYPE notification_status AS ENUM ('pending', 'sent', 'failed');

CREATE TABLE notification (
  id             uuid PRIMARY KEY,
  tenant_id      uuid NOT NULL REFERENCES tenant(id),
  kind           notification_kind NOT NULL,
  recipient_ref  uuid NOT NULL REFERENCES "user"(id),
  payload        jsonb NOT NULL,
  status         notification_status NOT NULL DEFAULT 'pending',
  sent_at        timestamptz,
  attempts       integer NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notification_attempts_nonneg CHECK (attempts >= 0),
  CONSTRAINT notification_sent_at_requires_sent
    CHECK (status = 'sent' OR sent_at IS NULL)
);

CREATE INDEX notification_tenant_recipient_idx ON notification (tenant_id, recipient_ref, created_at DESC);
CREATE INDEX notification_tenant_status_idx ON notification (tenant_id, status);

ALTER TABLE notification ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification FORCE ROW LEVEL SECURITY;

CREATE POLICY notification_tenant_isolation ON notification
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON notification TO vyra_app;
