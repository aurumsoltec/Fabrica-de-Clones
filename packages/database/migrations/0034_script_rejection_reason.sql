-- 0034 — script.rejection_reason (P22.03 AC-1, ADR-0037 additive minimal
-- extension).
--
-- T06 (SCRIPT_REVIEW -> REVISION_REQUESTED) already requires a non-empty
-- reason and emits it in the ScriptRejected event payload, but never
-- persisted it on the row itself — the version rail's "a rejected version
-- carries its rejection reason attached to it" (P22.03 AC-1) had nothing to
-- read. A plain nullable column, set only on rejection, never touched by any
-- other transition.

ALTER TABLE script ADD COLUMN rejection_reason text;
