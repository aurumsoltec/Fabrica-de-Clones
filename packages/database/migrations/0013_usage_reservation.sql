-- 0013 — usage_reservation, with the unique index that makes double
-- reservation structurally impossible (P6.02).
--
-- usage-ledger.md §1, §3, §5. ADR-0030. `content_item_id` is a forward
-- reference to `content_item` (P8 — out of scope here); no FK yet.

CREATE TYPE usage_reservation_status AS ENUM ('held', 'committed', 'released');

CREATE TABLE usage_reservation (
  id               uuid PRIMARY KEY,
  tenant_id        uuid NOT NULL REFERENCES tenant(id),
  -- Forward reference to billing_cycle (P6.06); FK added in 0015.
  cycle_id         uuid NOT NULL,
  -- Forward reference to content_item (P8, out of scope, NG3).
  content_item_id  uuid NOT NULL,
  seconds          integer NOT NULL CHECK (seconds > 0),
  -- AC-2 — explicit state so held, committed and released are distinguishable.
  status           usage_reservation_status NOT NULL DEFAULT 'held',
  -- AC-3 — representable exactly as specified: the T08 key
  -- sha256(scriptVersionId+voiceCloneId+params). The reservation's OWN
  -- idempotency key is content_item_id (usage-ledger.md §5, enforced by the
  -- partial unique index below); this column carries the generation
  -- attempt's key for traceability at the same lifecycle point.
  idempotency_key  text,
  expires_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (idempotency_key IS NULL OR idempotency_key ~ '^[0-9a-f]{64}$')
);

-- The decisive constraint (AC-1, AC-4): "one live reservation per content
-- item". A second concurrent reserve for the same content item cannot create
-- a second row; ON CONFLICT lets the loser observe the winner's row rather
-- than fail the request (AC-4).
CREATE UNIQUE INDEX usage_reservation_live
  ON usage_reservation (tenant_id, content_item_id)
  WHERE status = 'held';

CREATE INDEX usage_reservation_tenant_cycle_idx ON usage_reservation (tenant_id, cycle_id);
CREATE INDEX usage_reservation_status_idx ON usage_reservation (tenant_id, status);

ALTER TABLE usage_reservation ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_reservation FORCE ROW LEVEL SECURITY;

CREATE POLICY usage_reservation_tenant_isolation ON usage_reservation
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

-- A reservation is mutable by design (status transitions) — it is the table
-- that owns `status` (usage-ledger.md §1) — so it is not append-only. It is
-- never deleted, only transitioned, so DELETE is withheld regardless.
GRANT SELECT, INSERT, UPDATE ON usage_reservation TO vyra_app;

-- Now that usage_reservation exists, usage_ledger_entry.reservation_id can be
-- constrained (0012 created the column without a FK, since this table did
-- not exist yet).
ALTER TABLE usage_ledger_entry
  ADD CONSTRAINT usage_ledger_entry_reservation_id_fkey
  FOREIGN KEY (reservation_id) REFERENCES usage_reservation(id);
