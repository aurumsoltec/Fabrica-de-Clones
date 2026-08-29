-- 0035 — generation_attempt.script_version_id (P22.03 AC-5, ADR-0037
-- additive minimal extension).
--
-- T08's own input already carries `scriptVersionId` (used in its
-- idempotency key) but the attempt row never persisted which script
-- version it was generated from — the version rail's "a version that
-- produced a downstream generation is marked as such" had no data to read.
--
-- A plain, nullable FK. It records provenance only: never read by any
-- precondition/guard, never touches billing (usage reservation/commit),
-- idempotency, or the no-auto-rerender guarantee (FF-32) — those all key
-- off `attempt_id`/`content_item_id` exactly as before, unchanged.

ALTER TABLE generation_attempt ADD COLUMN script_version_id uuid REFERENCES script(id);
