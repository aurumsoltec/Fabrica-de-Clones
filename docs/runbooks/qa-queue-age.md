# Runbook — QA queue oldest item age

- **Alarm**: `observability.md` §4 "QA queue oldest item age" (above
  configured threshold, **medium**, RISK-18)
- **Owner/action**: QA lead

## Signal

`qa.queue_oldest_age_seconds` (P16.01) exceeds
`qa_queue_oldest_age_threshold_seconds` (P16.02 configuration).

## Impact

Items are waiting for a human `QA_REVIEWER` verdict (T13/T14) longer than
the operational target. `HUMAN_REQUIRED` is the canonical, non-configurable
MVP policy (`workflows-state-machines.md` §2.5) — **this alarm is a
staffing/throughput signal, never a reason to relax that policy.** No
automation may substitute for the human verdict; `FF-33` enforces this
structurally regardless of alarm pressure.

## Diagnosis

1. Check current QA reviewer headcount/availability against queue depth
   (`qa.queue_depth`, P16.01).
2. Check `qa.reviewer_throughput.count` per reviewer for an unusually low
   rate that might indicate a blocked reviewer (tooling issue) rather than
   genuine volume.

## Safe remediation

- Add reviewer capacity or reprioritize review order for the oldest items.
- If a tooling issue blocks reviewers (e.g., a broken QA screen), fix that
  — this is a product/engineering fix, escalate to engineering rather than
  treating it as a pure staffing problem.

## Rollback/escalation

- Escalate to the QA lead's manager if the backlog does not clear within a
  business day — this is a capacity-planning issue, not a same-hour fix in
  most cases.
- **Never** treat this alarm as license to skip or auto-pass a review.

## Verification

- `qa.queue_oldest_age_seconds` returns below threshold.
- Every item that reached `READY` in the interim still carries a QARecord
  with a non-null human `reviewerId` (`FF-33`'s own invariant — unaffected
  by this remediation).
