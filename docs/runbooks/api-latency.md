# Runbook — API P95 latency

- **Alarm**: `observability.md` §4 "API P95 latency" (read > 500 ms / write
  > 800 ms for 15 min, **medium**)
- **Owner/action**: on-call engineer

## Signal

`api.request.duration_ms` (P16.01), `p95` extended statistic, dimensioned by
`routeClass` (`read`/`write` — the same split `NFR-01`/`NFR-02` and
`scalability-gates.md` §1 use).

## Impact

This is a **scalability-gate observation trigger**
(`scalability-gates.md` §1), not an outage — requests are succeeding,
just slower than the target. Sustained past this threshold is the signal
`NFR-01`/`NFR-02` exist to protect.

## Diagnosis

1. Confirm which class (read or write) triggered and check the other for
   context — a write-only regression usually points at the database
   (locks, a slow write path), a read-only one at a missing index or an
   N+1 query.
2. Check for a concurrent `RDS CPU/connections` or `Compute CPU/memory`
   alarm — latency degradation is frequently a symptom of one of those,
   not an independent cause.
3. Check whether a specific route dominates the P95 (sample recent
   `api.request.duration_ms` emissions by route if route-level dimensions
   are added later; at MVP the metric is class-level only, so correlate
   with access logs by `correlationId` for route-level detail).

## Safe remediation

- Query/index-level fix at the identified route (no infrastructure change).
- If genuinely capacity-bound and query work is exhausted, this feeds gate
  **G-A** (`scalability-gates.md`: CPU/memory sustained, or availability
  impact from single-instance restarts) or **G-C** (database) — never
  promote without the recorded trigger and an ADR amendment.

## Rollback/escalation

- If a recent deploy correlates with the regression, prefer rollback
  (`production-rollback-restore.md`) over live optimization under pressure.
- Escalate to the engineering lead if latency does not improve within one
  evaluation window of a mitigation attempt.

## Verification

- P95 for the affected route class returns below its threshold for a full
  15-minute window.
