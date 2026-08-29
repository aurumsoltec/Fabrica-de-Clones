# Runbook — Usage commit constraint violation rate

- **Alarm**: `observability.md` §4 "Usage commit constraint violation rate"
  (above baseline, **high** — "indicates retry pathology")
- **Owner/action**: on-call engineer

## Signal

`usage.commit_violation.count` (P16.01) above its configured baseline (0 by
default, `P16.02`) — the `usage_commit_once` unique index
(`FF-07`) rejected a second commit attempt for a `generation_attempt_id`
that already has one.

## Impact

**No double-charge occurred** — the unique index is exactly what prevents
that (`FF-07`'s AC-b). This alarm fires on the *rejected attempt itself*,
which means something in the system tried to commit usage twice for the
same attempt: a retry path that is not as idempotent as intended, or a
duplicate webhook/poll racing against itself. It is a code-health signal,
not a billing-integrity incident.

## Diagnosis

1. Identify the `generation_attempt_id` and `correlation_id` of the
   rejected attempt from the application log around the constraint
   violation.
2. Trace the correlation chain (`observability.md` §2) to find what
   triggered the second commit attempt: a duplicate provider webhook
   (`FF-24` should already have deduped this at the webhook layer — if not,
   that is the actual bug), a reconciler racing a live poll, or a retried
   HTTP request that should have been idempotent.

## Safe remediation

- This is a **diagnose-and-fix-the-code** condition, not an operator
  action on production data: the constraint already protected the ledger.
  File the root cause (duplicate trigger source) as a bug against the
  specific path identified in diagnosis.
- No manual ledger adjustment is needed — the second commit was rejected,
  not applied.

## Rollback/escalation

- Escalate to engineering with the correlation trace; this is not resolved
  by an operations action alone.

## Verification

- `usage.commit_violation.count` returns to baseline once the duplicate-
  trigger source is fixed.
- `FF-07`'s property test (ledger fold equals independent expectation)
  remains green throughout — this alarm firing never implies `FF-07` broke.
