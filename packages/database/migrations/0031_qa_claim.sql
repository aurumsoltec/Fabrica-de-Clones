-- 0031 — content_item.qa_claimed_{by,at} (P22.06 AC-6, ADR-0037 minimal
-- additive extension).
--
-- QA queue claiming (RISK-18's exclusivity requirement) has no persisted
-- state anywhere in the schema. This is not a workflow-engine transition
-- (FF-06/I-CT1 protects `content_item.state` alone, unaffected here — a
-- claim never changes what state the item is in, only who is currently
-- reviewing it) — the same "plain, audited column on an existing row"
-- shape the P22.02 script-edit closure already established for `script.
-- body`.
--
-- NULL means "unclaimed". A claim is released either explicitly (both
-- columns set back to NULL) or implicitly once the item leaves QA (T13/T14
-- moving it to VIDEO_REVIEW or REVISION_REQUESTED) — the reviewer's own
-- verdict submission is itself the release, so no state can outlive its
-- relevance in the QA queue.

ALTER TABLE content_item
  ADD COLUMN qa_claimed_by uuid REFERENCES "user"(id),
  ADD COLUMN qa_claimed_at timestamptz;

ALTER TABLE content_item
  ADD CONSTRAINT content_item_qa_claim_paired
    CHECK ((qa_claimed_by IS NULL) = (qa_claimed_at IS NULL));
