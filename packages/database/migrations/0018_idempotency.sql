-- 0018 — idempotency_key (P7.05, ADR-0030).
--
-- Platform-owned: no tenant_id column, matching database-schema.md §3.7's
-- documented tuple exactly. Keyed by (key, actor_id, route) per
-- architecture.md §7's "Client mutation API" row.

CREATE TABLE idempotency_key (
  key               text NOT NULL,
  actor_id          text NOT NULL,
  route             text NOT NULL,
  request_hash      text NOT NULL,
  response_snapshot jsonb,
  created_at        timestamptz NOT NULL DEFAULT now(),
  expires_at        timestamptz NOT NULL,
  PRIMARY KEY (key, actor_id, route)
);

-- P16.04 cleanup scans this.
CREATE INDEX idempotency_key_expires_at_idx ON idempotency_key (expires_at);

GRANT SELECT, INSERT, UPDATE ON idempotency_key TO vyra_app;
