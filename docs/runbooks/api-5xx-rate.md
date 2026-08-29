# Runbook — API 5xx rate

- **Alarm**: `observability.md` §4 "API 5xx rate" (> 1% for 5 min, **high**)
- **Owner/action**: on-call engineer

## Signal

`(api.request.error.count / api.request.count) * 100` (P16.01/P16.02 metric
math) exceeding the configured percentage, sustained.

## Impact

A meaningful share of client requests are failing. Every 5xx is rendered by
the single `ProblemDetailsFilter` (`P1.08` AC-3) as `internal_error` with no
exception detail — the client sees a generic failure and a `correlationId`,
nothing else.

## Diagnosis

1. Pull the `correlationId` from a sample failing response and grep the
   structured logs for it (`observability.md` §2) — every log line for that
   request carries the same id, so the failure's real stack trace/exception
   is right there, redacted of anything sensitive (`FF-20`) but never of the
   diagnostic detail.
2. Check whether failures cluster on one route (a specific handler
   regression) or are spread evenly (a systemic issue — database, a shared
   dependency).
3. Check `RDS CPU/connections` and `Compute CPU/memory` alarms for a
   concurrent resource-pressure condition that could be the root cause.

## Safe remediation

- **Code regression**: roll back the deploy (`production-rollback-restore.md`)
  rather than attempting a forward fix under incident pressure.
- **Resource pressure**: follow `database-pressure.md` /
  `compute-pressure.md` as appropriate.
- **Upstream provider failure surfacing as a 5xx**: confirm via
  `provider.call.error.count`; if so, this is the same incident as
  `provider-authentication-failure.md` or a transient provider outage, not
  a VYRA defect.

## Rollback/escalation

- A deploy rollback is the fastest safe mitigation when the regression
  correlates with a recent release — see
  `production-rollback-restore.md` for the exact procedure (previous image
  kept for exactly this purpose, `aws-topology.md` §3).
- Escalate to the engineering lead if the cause is not identified within 15
  minutes of the alarm firing.

## Verification

- Error rate returns below 1% for a full evaluation window.
- The specific `correlationId` samples pulled during diagnosis are retested
  and succeed.
