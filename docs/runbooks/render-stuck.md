# Runbook — Render stuck in RENDERING

- **Alarm**: `observability.md` §4 "Render stuck in RENDERING" (beyond
  timeout, reconciler unable, **high**)
- **Owner/action**: on-call engineer

## Signal

`reconciliation.stuck_items.count` (P16.01) with dimension `loop=render` > 0
— the render reconciler (`provider-architecture.md` §7, 5-minute cadence,
`workflows-state-machines.md` §7) found an attempt whose `last_polled_at`
exceeds the reconciliation window with no terminal state, **and could not
resolve it automatically**.

## Impact

The reconciler's normal job is exactly this — picking up a `RENDERING` item
whose poll went stale and re-polling it, never abandoning it
(`workflows-state-machines.md` §5's crash-recovery note). This alarm fires
only when the reconciler itself could not resolve the state (e.g., the
provider's own job reference returns an unrecognized status, or the
provider is unreachable across multiple reconciler passes) — a case the
automated path did not anticipate.

## Diagnosis

1. Identify the attempt from the reconciler's own diagnostic log line
   (`observability.md` §2's correlation chain traces it back through
   submission).
2. Poll the provider directly (via the vendor's own API/console) for the
   job's real status — completed, failed, or still genuinely in progress.

## Safe remediation

- **Provider reports completed**: the reconciler should pick this up on its
  next pass once whatever blocked automatic resolution is fixed (e.g., a
  transient provider unavailability). If it does not, this indicates a
  reconciler bug — escalate rather than manually forcing a state transition
  outside the workflow engine (`FF-06`: `content_item.state` changes only
  via `modules/workflow`).
- **Provider reports failed**: same — let the reconciler's own T12 path
  handle it once it can reach the provider; do not hand-write a state
  change.
- **Provider unreachable entirely**: this is a provider outage; wait for
  recovery, the reconciler will resolve it once the provider responds
  again. No commit is at risk either way — T11's commit only ever happens
  on a provider-reported completed generation.

## Rollback/escalation

- Never manually set `content_item.state` directly — every write must go
  through the workflow engine (`FF-06`'s structural guarantee). If the
  reconciler cannot resolve the item after the provider is confirmed
  responsive again, escalate to engineering: this is a reconciler defect,
  not an operational fix.

## Verification

- `reconciliation.stuck_items.count` for `loop=render` returns to 0.
- The affected item reaches a terminal or next-expected state
  (`INGESTING` or `FAILED`) via the normal transition path.
