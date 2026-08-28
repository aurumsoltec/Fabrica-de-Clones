-- 0026 — campaign, social_connection (P13.01, P13.02).
--
-- database-schema.md §3.6. Both client-owned; migration 0020's own comment on
-- `scheduled_publication.channel_id` names this migration as the one that
-- closes that forward reference.

-- ── campaign — editorial grouping (P13.01, FR-CA01, domain-model.md §8) ────

CREATE TABLE campaign (
  id            uuid PRIMARY KEY,
  tenant_id     uuid NOT NULL REFERENCES tenant(id),
  name          text NOT NULL,
  window_start  date,
  window_end    date,
  objective     text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (window_end IS NULL OR window_start IS NULL OR window_end >= window_start)
);

CREATE INDEX campaign_tenant_idx ON campaign (tenant_id);

ALTER TABLE campaign ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaign FORCE ROW LEVEL SECURITY;

CREATE POLICY campaign_tenant_isolation ON campaign
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON campaign TO vyra_app;

-- content_request.campaign_id and content_item.campaign_id were forward
-- references (schema/content.ts's own comment: "P13, out of scope"); close
-- them now that campaign exists.
ALTER TABLE content_request
  ADD CONSTRAINT content_request_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaign(id);
ALTER TABLE content_item
  ADD CONSTRAINT content_item_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaign(id);

-- ── social_connection — OAuth channel, ciphertext-only (P13.02, P13.11) ────
--
-- FF-10 / I-SP1: no plaintext token column exists, structurally — there is
-- no `access_token`/`refresh_token` text column to add one to by mistake.
-- security-architecture.md §5: "Only ciphertext is stored." The envelope's
-- KMS-wrapped per-tenant data key is a live-AWS concern (P17); the ciphertext
-- shape here is stable regardless of which key management backend wraps the
-- data key that produced it.

CREATE TYPE social_platform AS ENUM ('instagram', 'facebook', 'tiktok');
CREATE TYPE social_connection_status AS ENUM (
  'connect', 'active', 'expiring', 'refreshed', 'revoked', 'invalid'
);

CREATE TABLE social_connection (
  id                       uuid PRIMARY KEY,
  tenant_id                uuid NOT NULL REFERENCES tenant(id),
  platform                 social_platform NOT NULL,
  external_account_ref     text NOT NULL,
  scopes                   text[] NOT NULL DEFAULT '{}',
  access_token_ciphertext  bytea NOT NULL,
  refresh_token_ciphertext bytea,
  token_expires_at         timestamptz,
  status                   social_connection_status NOT NULL DEFAULT 'connect',
  -- P13.04 — the failing prerequisite named, so remediation is actionable.
  health_check_failed_reason text,
  connected_at             timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX social_connection_tenant_idx ON social_connection (tenant_id);
-- The refresh reconciler's own claim query (P13.03 AC-1).
CREATE INDEX social_connection_expiring_idx
  ON social_connection (token_expires_at)
  WHERE status IN ('active', 'expiring');

-- At most one non-revoked/invalid connection per tenant+platform+account —
-- reconnecting the same account updates the existing row rather than
-- creating a duplicate live channel.
CREATE UNIQUE INDEX social_connection_live_account_idx
  ON social_connection (tenant_id, platform, external_account_ref)
  WHERE status NOT IN ('revoked', 'invalid');

ALTER TABLE social_connection ENABLE ROW LEVEL SECURITY;
ALTER TABLE social_connection FORCE ROW LEVEL SECURITY;

CREATE POLICY social_connection_tenant_isolation ON social_connection
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON social_connection TO vyra_app;

-- scheduled_publication.channel_id now has a real home.
ALTER TABLE scheduled_publication
  ADD CONSTRAINT scheduled_publication_channel_id_fkey FOREIGN KEY (channel_id) REFERENCES social_connection(id);
