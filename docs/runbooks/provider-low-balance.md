# Runbook — Provider low balance

- **Alarm**: `observability.md` §4 "Provider low balance" (below configured
  threshold, **high**)
- **Owner/action**: operations manager

## Signal

`provider.balance.depleted` (P16.05/P16.01), dimensioned by `vendor=heygen`
and `kind` (`web_studio` or `api` — `provider-cost-ledger.md` §5 / GATE-HG03:
the two kinds are never summed, so this alarm can fire for one kind while
the other is healthy).

## Impact

`P16.05`'s hourly sync already moved every affected item (anything in
`RENDER_QUEUED`/`RENDERING`, platform-wide) to `BLOCKED` with reason
`provider_balance_depleted` via T22, and notified each affected request's
owner in-app. New render submissions for the depleted kind will fail (or,
because the reconciler already ran, are pre-emptively blocked) rather than
failing repeatedly against an empty account — this alarm is the operator's
signal to top up, not a signal that anything is broken in VYRA.

## Diagnosis

1. Confirm which balance kind is depleted from the alarm dimension.
2. Check `GET /control/provider-balance` (`api-contracts.md` §5) for the
   current recorded balance and when it was last synced.
3. Confirm this is a genuine depletion and not a stale/failed sync: if
   `provider_operational_snapshot.observed_at` is more than ~2 sync cycles
   old, the sync loop itself may be the problem (check its own error logs),
   not the balance.

## Safe remediation

1. Top up the HeyGen account balance for the affected kind (web/Studio
   credits and API credits are purchased/managed separately at the vendor —
   confirm which one via the vendor's own dashboard before acting).
2. Wait for the next hourly sync (or trigger `syncHeyGenBalances` manually
   if urgent) to confirm `provider.balance.depleted` clears.
3. Blocked items are **not** automatically unblocked by a balance top-up —
   `T22`'s compensation is "manual unblock only"
   (`workflows-state-machines.md`). An operator must explicitly move each
   affected item out of `BLOCKED` once capacity is confirmed restored.

## Rollback/escalation

- No commit is ever reversed by this condition — `T22`'s effect is "release
  *held* reservations only, never reverse a commit"
  (`workflows-state-machines.md` §2.4). A render that already completed and
  was billed stays billed regardless of a subsequent depletion.
- If depletion recurs frequently, escalate to the commercial owner: this is
  a capacity-planning/budget signal, not a one-off incident.

## Verification

- `provider.balance.depleted` returns to 0 for the affected kind.
- Previously blocked items are explicitly unblocked (an audited manual
  action) and resume through `RENDER_QUEUED`.
- No provider credential or account number appears in this runbook or in
  the incident record.
