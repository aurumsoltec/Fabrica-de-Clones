-- 0006 — webhook_event intake (P7.06, ADR-0031).
--
-- Platform-owned: no tenant_id column, matching database-schema.md §3.7's
-- documented tuple exactly. UNIQUE (provider, provider_event_id) is the
-- replay-protection mechanism itself.

CREATE TABLE webhook_event (
  id                  uuid PRIMARY KEY,
  provider            text NOT NULL,
  provider_event_id   text NOT NULL,
  signature_verified  boolean NOT NULL,
  received_at         timestamptz NOT NULL DEFAULT now(),
  processed_at        timestamptz,
  payload             jsonb NOT NULL,
  CONSTRAINT webhook_event_provider_event_idx UNIQUE (provider, provider_event_id)
);

-- The "enqueue processing" set — see schema/webhook.ts's doc comment.
CREATE INDEX webhook_event_unprocessed_idx ON webhook_event (received_at) WHERE processed_at IS NULL;

GRANT SELECT, INSERT, UPDATE ON webhook_event TO vyra_app;
