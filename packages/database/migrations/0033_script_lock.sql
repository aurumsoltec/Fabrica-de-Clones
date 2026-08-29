-- 0033 — content_item.script_locked_{by,at} (P22.02 AC-6, ADR-0037 minimal
-- additive extension).
--
-- Single-writer script editing (ASM-P22-03) has no persisted state anywhere
-- in the schema. Same shape as migration 0031's QA claim: a plain, audited
-- column pair on an existing row, never a `content_item.state` write
-- (FF-06/I-CT1 unaffected — a script lock never changes what state the item
-- is in, only who currently holds the write lock on its script).
--
-- NULL means "unlocked". A lock is released explicitly or force-transferred
-- via "Take over" (never a timeout — this is a single-writer editing lock,
-- not a queue claim with a natural completion event to auto-release on).

ALTER TABLE content_item
  ADD COLUMN script_locked_by uuid REFERENCES "user"(id),
  ADD COLUMN script_locked_at timestamptz;

ALTER TABLE content_item
  ADD CONSTRAINT content_item_script_lock_paired
    CHECK ((script_locked_by IS NULL) = (script_locked_at IS NULL));
