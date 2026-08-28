-- 0027 — performance_snapshot (P14.01, P14.03).
--
-- database-schema.md §3.6: "performance_snapshot(id, tenant_id,
-- publication_id, platform, external_content_id, captured_at,
-- captured_bucket, views NULL, reach NULL, likes NULL, comments NULL,
-- shares NULL, saves NULL, watch_time NULL, avg_watch_time NULL,
-- engagement NULL, raw_payload jsonb) UNIQUE (publication_id, captured_bucket)".
--
-- I-PF1: absence never means zero — every normalized column is nullable and
-- carries no default. I-PF2: raw_payload is retained (never discarded) so a
-- snapshot can be re-normalized without refetching; it is NOT NULL because a
-- row exists only once a collection actually succeeded (`performance.md`
-- §5's "gap" is the *absence* of a row, never a row with a fabricated or
-- null raw_payload).
--
-- `captured_bucket` is `text`, not an enum: P14.02 AC-2 requires the window
-- set to be configuration, not a constant — a Postgres enum would make
-- adding a window a migration.

CREATE TABLE performance_snapshot (
  id                  uuid PRIMARY KEY,
  tenant_id           uuid NOT NULL REFERENCES tenant(id),
  publication_id      uuid NOT NULL REFERENCES scheduled_publication(id),
  platform            social_platform NOT NULL,
  external_content_id text NOT NULL,
  captured_at         timestamptz NOT NULL,
  captured_bucket     text NOT NULL,
  views               bigint,
  reach               bigint,
  likes               bigint,
  comments            bigint,
  shares              bigint,
  saves               bigint,
  watch_time          integer,
  avg_watch_time      integer,
  engagement          numeric,
  raw_payload         jsonb NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT performance_snapshot_views_nonneg CHECK (views IS NULL OR views >= 0),
  CONSTRAINT performance_snapshot_reach_nonneg CHECK (reach IS NULL OR reach >= 0),
  CONSTRAINT performance_snapshot_likes_nonneg CHECK (likes IS NULL OR likes >= 0),
  CONSTRAINT performance_snapshot_comments_nonneg CHECK (comments IS NULL OR comments >= 0),
  CONSTRAINT performance_snapshot_shares_nonneg CHECK (shares IS NULL OR shares >= 0),
  CONSTRAINT performance_snapshot_saves_nonneg CHECK (saves IS NULL OR saves >= 0),
  CONSTRAINT performance_snapshot_watch_time_nonneg CHECK (watch_time IS NULL OR watch_time >= 0),
  CONSTRAINT performance_snapshot_avg_watch_time_nonneg CHECK (avg_watch_time IS NULL OR avg_watch_time >= 0),
  CONSTRAINT performance_snapshot_engagement_nonneg CHECK (engagement IS NULL OR engagement >= 0)
);

-- I-PF1/I-PF3 (architecture.md §7) — idempotent collection: a retried
-- collection for the same bucket inserts nothing twice (ADR-0030, P14.03).
CREATE UNIQUE INDEX performance_snapshot_bucket_idx
  ON performance_snapshot (publication_id, captured_bucket);

CREATE INDEX performance_snapshot_tenant_idx ON performance_snapshot (tenant_id);

-- The read path's own filter shape (`api-contracts.md` §3.5,
-- `GET /performance?contentItemId=&platform=&window=`) joins through
-- scheduled_publication for content_item_id, so the hot path is
-- (tenant_id, publication_id) and (tenant_id, platform).
CREATE INDEX performance_snapshot_tenant_publication_idx
  ON performance_snapshot (tenant_id, publication_id);
CREATE INDEX performance_snapshot_tenant_platform_idx
  ON performance_snapshot (tenant_id, platform);

ALTER TABLE performance_snapshot ENABLE ROW LEVEL SECURITY;
ALTER TABLE performance_snapshot FORCE ROW LEVEL SECURITY;

CREATE POLICY performance_snapshot_tenant_isolation ON performance_snapshot
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

-- Append-only: a snapshot is written once by a successful collection and
-- never revised in place (I-PF2 — re-normalization reads raw_payload and
-- writes a *new* bucket's row, it never mutates an existing one). No
-- UPDATE/DELETE grant, mirroring brand_compliance_check's append-only shape
-- (migration 0025) rather than adding a trigger, since the collector's own
-- `INSERT ... ON CONFLICT DO NOTHING` already makes a second write a no-op
-- at the statement level.
GRANT SELECT, INSERT ON performance_snapshot TO vyra_app;
