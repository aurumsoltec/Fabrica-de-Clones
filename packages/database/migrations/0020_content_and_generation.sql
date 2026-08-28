-- 0020 — content, generation and publication schema (P8.01, P8.02, P8.05,
-- P8.06, P8.07).
--
-- database-schema.md §3.4. workflows-state-machines.md §2.1, §2.2. ADR-0034.
--
-- Table creation order follows the dependency graph so every FK is added at
-- creation rather than deferred, except where the referenced table genuinely
-- does not exist yet in this migration (documented per column, same
-- forward-reference convention as 0012/0013).

-- ── content_item state vocabulary (workflows-state-machines.md §2.1) ───────
CREATE TYPE content_item_state AS ENUM (
  'REQUESTED', 'BRIEFING', 'SCRIPTING', 'SCRIPT_REVIEW', 'SCRIPT_APPROVED',
  'VOICE_GENERATION', 'RENDER_QUEUED', 'RENDERING', 'INGESTING', 'QA',
  'VIDEO_REVIEW', 'READY', 'SCHEDULED', 'PUBLISHING', 'PUBLISHED', 'ARCHIVED',
  'REVISION_REQUESTED', 'REJECTED', 'FAILED', 'CANCELLED', 'BLOCKED'
);

-- P8.02 AC-2 — BLOCKED carries a reason, and ingestion_failed (T11b) is
-- distinguishable from every T22 reason. script_revision_limit_exceeded is
-- T07's own BLOCKED reason, not a T22 reason.
CREATE TYPE content_item_blocked_reason AS ENUM (
  'ingestion_failed', 'consent_revoked', 'twin_revoked', 'voice_revoked',
  'subscription_suspended', 'entitlement_exhausted',
  'script_revision_limit_exceeded'
);

CREATE TYPE generation_attempt_kind AS ENUM ('voice', 'video');
CREATE TYPE generation_attempt_status AS ENUM ('pending', 'submitted', 'completed', 'failed');
CREATE TYPE asset_ingestion_state AS ENUM ('pending', 'retrying', 'succeeded', 'failed');
CREATE TYPE media_asset_kind AS ENUM ('audio', 'video', 'thumbnail');
CREATE TYPE qa_policy AS ENUM ('HUMAN_REQUIRED', 'AI_ASSISTED', 'AUTOMATED');
CREATE TYPE qa_verdict AS ENUM ('pass', 'fail');
CREATE TYPE scheduled_publication_mode AS ENUM ('auto', 'manual');
CREATE TYPE scheduled_publication_status AS ENUM ('scheduled', 'publishing', 'published', 'failed', 'cancelled');

-- ── media_asset — client-owned, no dependency on content_item (§3.4) ───────
CREATE TABLE media_asset (
  id               uuid PRIMARY KEY,
  tenant_id        uuid NOT NULL REFERENCES tenant(id),
  kind             media_asset_kind NOT NULL,
  s3_key           text NOT NULL,
  bytes            bigint NOT NULL CHECK (bytes > 0),
  duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds > 0),
  checksum         text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, s3_key)
);

CREATE INDEX media_asset_tenant_idx ON media_asset (tenant_id);

ALTER TABLE media_asset ENABLE ROW LEVEL SECURITY;
ALTER TABLE media_asset FORCE ROW LEVEL SECURITY;

CREATE POLICY media_asset_tenant_isolation ON media_asset
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

-- I-MA1 — no media asset is served directly; access is via signed URLs
-- issued by a later story. No UPDATE: a row is immutable once ingested.
GRANT SELECT, INSERT ON media_asset TO vyra_app;

-- ── content_request — client-owned (P8.01) ──────────────────────────────────
-- ASM-CR01 — only objective and channel are mandatory (FR-CR03).
CREATE TABLE content_request (
  id           uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL REFERENCES tenant(id),
  objective    text NOT NULL,
  subject      text,
  channel      text NOT NULL,
  -- Forward reference to campaign (out of scope, P13); no FK yet.
  campaign_id  uuid,
  "references" jsonb NOT NULL DEFAULT '[]'::jsonb,
  guidance     text,
  format       text,
  priority     text,
  desired_date date,
  requested_by uuid NOT NULL REFERENCES "user"(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX content_request_tenant_idx ON content_request (tenant_id);
CREATE INDEX content_request_campaign_idx ON content_request (tenant_id, campaign_id) WHERE campaign_id IS NOT NULL;

ALTER TABLE content_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE content_request FORCE ROW LEVEL SECURITY;

CREATE POLICY content_request_tenant_isolation ON content_request
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

-- Immutable once created: a request is a record of what was asked for, not
-- an editable draft (revisions happen on the script, not the request).
GRANT SELECT, INSERT ON content_request TO vyra_app;

-- ── content_item — the workflow-carrying entity (P8.02) ─────────────────────
-- I-CT1 — state changes only through the workflow engine (FF-06, P8.11).
-- current_script_id / current_render_job_id are forward references within
-- this same migration (script, render_job are created below); their FK
-- constraints are added once those tables exist, same pattern as 0012/0013.
CREATE TABLE content_item (
  id                     uuid PRIMARY KEY,
  tenant_id              uuid NOT NULL REFERENCES tenant(id),
  request_id             uuid NOT NULL REFERENCES content_request(id),
  state                  content_item_state NOT NULL DEFAULT 'REQUESTED',
  current_script_id      uuid,
  current_render_job_id  uuid,
  media_asset_id         uuid REFERENCES media_asset(id),
  -- Forward reference to campaign (out of scope, P13); no FK yet.
  campaign_id            uuid,
  blocked_reason_code    content_item_blocked_reason,
  state_entered_at       timestamptz NOT NULL DEFAULT now(),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  -- P8.02 AC-2 — a reason exists if and only if the item is BLOCKED.
  CHECK (
    (state = 'BLOCKED' AND blocked_reason_code IS NOT NULL) OR
    (state <> 'BLOCKED' AND blocked_reason_code IS NULL)
  )
);

CREATE INDEX content_item_tenant_state_idx ON content_item (tenant_id, state);
CREATE INDEX content_item_request_idx ON content_item (tenant_id, request_id);

ALTER TABLE content_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE content_item FORCE ROW LEVEL SECURITY;

CREATE POLICY content_item_tenant_isolation ON content_item
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

-- FF-06 / P8.11 — vyra_app may UPDATE the row (other columns change over the
-- item's life), but nothing outside modules/workflow may exercise that grant
-- on the `state` column; that boundary is enforced statically (FF-06), not
-- by revoking the privilege, because non-state columns are legitimately
-- written by other code paths (e.g. media_asset_id by the ingestion path).
GRANT SELECT, INSERT, UPDATE ON content_item TO vyra_app;

-- ── context_snapshot — the assembled generation context (P8.01 §6) ─────────
-- Forward references: retrieval_trace_id (P9, knowledge), prompt_version_id
-- and model_policy_id (P10, intelligence) do not exist yet; plain uuid.
CREATE TABLE context_snapshot (
  id                    uuid PRIMARY KEY,
  tenant_id             uuid NOT NULL REFERENCES tenant(id),
  content_item_id       uuid NOT NULL REFERENCES content_item(id),
  identity_version_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
  retrieval_trace_id    uuid,
  prompt_version_id     uuid,
  model_policy_id       uuid,
  channel               text NOT NULL,
  objective             text NOT NULL,
  created_at            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX context_snapshot_item_idx ON context_snapshot (tenant_id, content_item_id);

ALTER TABLE context_snapshot ENABLE ROW LEVEL SECURITY;
ALTER TABLE context_snapshot FORCE ROW LEVEL SECURITY;

CREATE POLICY context_snapshot_tenant_isolation ON context_snapshot
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

-- I-CT2 — every generation is traceable to the exact context that produced
-- it; a snapshot is never edited after the fact.
GRANT SELECT, INSERT ON context_snapshot TO vyra_app;

-- ── briefing — one per request (P8.04 T02/T03) ──────────────────────────────
-- Forward reference: prompt_version_id (P10); plain uuid.
CREATE TABLE briefing (
  id                  uuid PRIMARY KEY,
  tenant_id           uuid NOT NULL REFERENCES tenant(id),
  request_id          uuid NOT NULL REFERENCES content_request(id),
  body                text NOT NULL,
  prompt_version_id   uuid,
  context_snapshot_id uuid REFERENCES context_snapshot(id),
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX briefing_request_idx ON briefing (tenant_id, request_id);

ALTER TABLE briefing ENABLE ROW LEVEL SECURITY;
ALTER TABLE briefing FORCE ROW LEVEL SECURITY;

CREATE POLICY briefing_tenant_isolation ON briefing
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT ON briefing TO vyra_app;

-- ── script — versioned by insertion (P8.04 T04/T06/T07) ────────────────────
CREATE TYPE script_status AS ENUM ('current', 'superseded', 'rejected');

CREATE TABLE script (
  id                          uuid PRIMARY KEY,
  tenant_id                   uuid NOT NULL REFERENCES tenant(id),
  content_item_id             uuid NOT NULL REFERENCES content_item(id),
  version_number              integer NOT NULL CHECK (version_number > 0),
  body                        text NOT NULL,
  word_count                  integer NOT NULL CHECK (word_count >= 0),
  estimated_duration_seconds  integer NOT NULL CHECK (estimated_duration_seconds >= 0),
  status                      script_status NOT NULL DEFAULT 'current',
  context_snapshot_id         uuid REFERENCES context_snapshot(id),
  created_at                  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (content_item_id, version_number)
);

CREATE INDEX script_item_idx ON script (tenant_id, content_item_id);

ALTER TABLE script ENABLE ROW LEVEL SECURITY;
ALTER TABLE script FORCE ROW LEVEL SECURITY;

CREATE POLICY script_tenant_isolation ON script
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

-- A revision creates a new row (T07); the prior version's status moves to
-- superseded/rejected — the only UPDATE this table ever needs.
GRANT SELECT, INSERT, UPDATE ON script TO vyra_app;

-- Close the forward reference from content_item (this table now exists).
ALTER TABLE content_item
  ADD CONSTRAINT content_item_current_script_id_fkey
  FOREIGN KEY (current_script_id) REFERENCES script(id);

-- ── generation_attempt — one row per provider submission (P8.05) ───────────
-- I-GA1 — one attempt maps to at most one provider submission; a retry
-- reuses idempotency_key rather than creating a new attempt.
CREATE TABLE generation_attempt (
  id                        uuid PRIMARY KEY,
  tenant_id                 uuid NOT NULL REFERENCES tenant(id),
  content_item_id           uuid NOT NULL REFERENCES content_item(id),
  attempt_number            integer NOT NULL CHECK (attempt_number > 0),
  kind                      generation_attempt_kind NOT NULL,
  status                    generation_attempt_status NOT NULL DEFAULT 'pending',
  idempotency_key           text NOT NULL,
  provider_job_id           text,
  provider_asset_ref        text,
  identity_version_ref      jsonb NOT NULL DEFAULT '{}'::jsonb,
  started_at                timestamptz NOT NULL DEFAULT now(),
  completed_at              timestamptz,
  -- I-GA2 — set only when the provider reported a completed billable
  -- generation; the sole input to usage commit, independent of ingestion.
  produced_duration_seconds integer CHECK (produced_duration_seconds IS NULL OR produced_duration_seconds > 0),
  failure_class             text,
  UNIQUE (tenant_id, idempotency_key),
  UNIQUE (content_item_id, kind, attempt_number)
);

CREATE INDEX generation_attempt_item_idx ON generation_attempt (tenant_id, content_item_id);
CREATE INDEX generation_attempt_status_idx ON generation_attempt (tenant_id, status);

ALTER TABLE generation_attempt ENABLE ROW LEVEL SECURITY;
ALTER TABLE generation_attempt FORCE ROW LEVEL SECURITY;

CREATE POLICY generation_attempt_tenant_isolation ON generation_attempt
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

-- I-GA3 — a completed attempt is never rewritten to failed by an ingestion
-- problem; ingestion state lives on asset_ingestion instead. UPDATE is still
-- granted because status/completed_at/produced_duration_seconds legitimately
-- change as the attempt progresses from pending to its terminal status.
GRANT SELECT, INSERT, UPDATE ON generation_attempt TO vyra_app;

-- ── render_job — video submission detail (P8.05 T10) ────────────────────────
CREATE TABLE render_job (
  id              uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL REFERENCES tenant(id),
  attempt_id      uuid NOT NULL REFERENCES generation_attempt(id),
  provider_ref    text NOT NULL,
  engine          text NOT NULL,
  submitted_at    timestamptz NOT NULL DEFAULT now(),
  provider_status text,
  last_polled_at  timestamptz
);

CREATE INDEX render_job_attempt_idx ON render_job (tenant_id, attempt_id);
-- The render reconciler (workflows-state-machines.md §7) scans for attempts
-- stuck in RENDERING beyond a timeout, keyed off staleness of last_polled_at.
CREATE INDEX render_job_polled_idx ON render_job (last_polled_at);

ALTER TABLE render_job ENABLE ROW LEVEL SECURITY;
ALTER TABLE render_job FORCE ROW LEVEL SECURITY;

CREATE POLICY render_job_tenant_isolation ON render_job
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON render_job TO vyra_app;

-- Close the forward reference from content_item (this table now exists).
ALTER TABLE content_item
  ADD CONSTRAINT content_item_current_render_job_id_fkey
  FOREIGN KEY (current_render_job_id) REFERENCES render_job(id);

-- ── asset_ingestion — VYRA-owned-storage copy tracking (P8.05, ADR-0034) ───
-- I-GA3 — ingestion state is tracked here, separately from the attempt's own
-- (billable) status.
CREATE TABLE asset_ingestion (
  id                  uuid PRIMARY KEY,
  tenant_id           uuid NOT NULL REFERENCES tenant(id),
  attempt_id          uuid NOT NULL REFERENCES generation_attempt(id),
  provider_asset_ref  text NOT NULL,
  state               asset_ingestion_state NOT NULL DEFAULT 'pending',
  attempts            integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error          text,
  media_asset_id      uuid REFERENCES media_asset(id),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, attempt_id)
);

-- The ingestion reconciler (§7) scans pending/retrying rows.
CREATE INDEX asset_ingestion_pending_idx ON asset_ingestion (state) WHERE state IN ('pending', 'retrying');

ALTER TABLE asset_ingestion ENABLE ROW LEVEL SECURITY;
ALTER TABLE asset_ingestion FORCE ROW LEVEL SECURITY;

CREATE POLICY asset_ingestion_tenant_isolation ON asset_ingestion
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON asset_ingestion TO vyra_app;

-- ── qa_record — the VYRA QA verdict a T13/T14 transition writes (P8.06) ────
-- The rich QARecord aggregate (findings workflow, reviewer assignment) is
-- P12.01; this table carries only what T13/T14's precondition and effect
-- need: an explicit human verdict, once, per attempt.
CREATE TABLE qa_record (
  id               uuid PRIMARY KEY,
  tenant_id        uuid NOT NULL REFERENCES tenant(id),
  content_item_id  uuid NOT NULL REFERENCES content_item(id),
  attempt_id       uuid NOT NULL REFERENCES generation_attempt(id),
  policy           qa_policy NOT NULL DEFAULT 'HUMAN_REQUIRED',
  reviewer_id      uuid NOT NULL REFERENCES "user"(id),
  verdict          qa_verdict NOT NULL,
  findings         jsonb NOT NULL DEFAULT '{}'::jsonb,
  decided_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (attempt_id)
);

CREATE INDEX qa_record_item_idx ON qa_record (tenant_id, content_item_id);

ALTER TABLE qa_record ENABLE ROW LEVEL SECURITY;
ALTER TABLE qa_record FORCE ROW LEVEL SECURITY;

CREATE POLICY qa_record_tenant_isolation ON qa_record
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

-- A verdict, once recorded, is never edited (I-CT3's guarantee depends on
-- this): only INSERT, guarded by the UNIQUE(attempt_id) above.
GRANT SELECT, INSERT ON qa_record TO vyra_app;

-- ── scheduled_publication — calendar entry (P8.07 T17-T20) ─────────────────
-- Forward reference: channel_id (social_connection, P13); plain uuid.
CREATE TABLE scheduled_publication (
  id                uuid PRIMARY KEY,
  tenant_id         uuid NOT NULL REFERENCES tenant(id),
  content_item_id   uuid NOT NULL REFERENCES content_item(id),
  channel_id        uuid NOT NULL,
  scheduled_for     timestamptz NOT NULL,
  mode              scheduled_publication_mode NOT NULL DEFAULT 'manual',
  status            scheduled_publication_status NOT NULL DEFAULT 'scheduled',
  external_post_id  text,
  attempt_count     integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_error_class  text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

-- I-SP2 companion — at most one non-cancelled schedule per (item, channel).
-- A partial unique index, not a table constraint, since WHERE is only valid
-- on CREATE [UNIQUE] INDEX (same pattern as usage_reservation_live, 0013).
CREATE UNIQUE INDEX scheduled_publication_live
  ON scheduled_publication (content_item_id, channel_id)
  WHERE status <> 'cancelled';

-- The publication dispatcher (§6) selects due rows FOR UPDATE SKIP LOCKED.
CREATE INDEX scheduled_publication_due_idx ON scheduled_publication (scheduled_for) WHERE status = 'scheduled';

ALTER TABLE scheduled_publication ENABLE ROW LEVEL SECURITY;
ALTER TABLE scheduled_publication FORCE ROW LEVEL SECURITY;

CREATE POLICY scheduled_publication_tenant_isolation ON scheduled_publication
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

-- I-SP2 — external_post_id is written exactly once (T19); status/attempt
-- transitions are the only other mutations, hence UPDATE, never DELETE
-- (cancellation is a status, not a row removal).
GRANT SELECT, INSERT, UPDATE ON scheduled_publication TO vyra_app;

-- ── close forward references from P6 (0012, 0013) ───────────────────────────
-- generation_attempt and content_item now exist; usage_ledger_entry and
-- usage_reservation created these columns as plain uuid, documented as
-- forward references to this epic.
ALTER TABLE usage_ledger_entry
  ADD CONSTRAINT usage_ledger_entry_generation_attempt_id_fkey
  FOREIGN KEY (generation_attempt_id) REFERENCES generation_attempt(id);

ALTER TABLE usage_reservation
  ADD CONSTRAINT usage_reservation_content_item_id_fkey
  FOREIGN KEY (content_item_id) REFERENCES content_item(id);
