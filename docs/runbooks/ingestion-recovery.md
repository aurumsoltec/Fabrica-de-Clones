# Runbook — Ingestion failed after retry budget

- **Alarm**: `observability.md` §4 "Ingestion failed after retry budget" (any
  `BLOCKED(ingestion_failed)`, **high**)
- **Owner/action**: `OPERATIONS_MANAGER` (the only role T11c authorizes)
- **Closes**: the `P11.06` AC-6 manual-recovery deferral; `P16.03` AC-3

## Signal

`ingestion.committed_without_asset`-adjacent: `ingestion.failed.count` > 0
(P16.01), or directly, a `content_item` reaching state
`BLOCKED` with `blocked_reason_code = 'ingestion_failed'`
(`workflows-state-machines.md` T11b).

## Impact

The provider **already produced and billed a completed generation** (T11
committed usage before ingestion ever started — `workflows-state-machines.md`
§2.4: "Ingestion into VYRA storage is *not* a precondition of the commit").
Ingestion into VYRA-owned S3 then failed repeatedly and exhausted
`INGESTION_RETRY_BUDGET` (`packages/config`). The client has been billed for
a video that is not yet in VYRA. This is a client-visible block, not a data-
loss incident: the provider's asset reference is preserved.

## Guard — read this before doing anything

**G-5 (No-auto-rerender guard, FF-32): a missing or un-ingested asset is
never a trigger for a new billable render.** The only sanctioned recovery
path is **T11c** — an operator-triggered retry of the *ingestion copy only*,
using the already-preserved `providerJobId`/provider asset reference. There
is no procedure in this runbook, and none should ever be invented, that
creates a new `GenerationAttempt` or calls `VideoProvider.submit` for this
item. `FF-32`'s static check enforces this structurally in code; this
runbook enforces it operationally.

## Diagnosis

1. Find the blocked item: `content_item.blocked_reason_code = 'ingestion_failed'`.
2. Read `asset_ingestion` for the item's attempt: `last_error` names the
   actual copy failure (a transient S3/network error, a checksum mismatch,
   or the provider asset having genuinely expired/been deleted upstream).
3. If the provider asset reference has expired or is unreachable at the
   provider (confirm via the provider's own console/API, never guessed),
   this is **not** recoverable by retry — escalate; see below.

## Safe remediation — T11c operator retry

1. Confirm the underlying copy failure is transient and now resolved
   (network path restored, S3 permissions fixed, provider asset still
   reachable).
2. Trigger **T11c** (`BLOCKED(ingestion_failed) → INGESTING`) as
   `OPERATIONS_MANAGER` with the attempt's id — this re-attempts the copy
   using the preserved provider reference only. `T11c`'s own idempotency key
   (`attemptId+ingestretry`) makes a repeated trigger a no-op past the first
   real retry, so re-running this step is always safe.
3. The item proceeds through `T11a` (succeeds → `QA`) exactly as it would
   have originally, or exhausts the retry budget again and returns to
   `BLOCKED(ingestion_failed)` for another diagnosis pass.

## Rollback/escalation

- **There is no rollback that reverses the commit.** The commit is final by
  design (`workflows-state-machines.md` T11: "none — commit is final").
  Recovery only ever moves forward through ingestion, never backward
  through billing.
- If the provider asset is confirmed permanently unreachable, escalate to
  the operations manager and the client-facing team: the resolution is a
  manual credit/adjustment decision (`usage_ledger_entry` adjustment,
  `usage-ledger.md` §1), which is a business decision outside this runbook's
  scope, not a system action.

## Verification

- The item leaves `BLOCKED(ingestion_failed)` and reaches `QA` (success) or
  is escalated with a documented reason (permanent failure).
- `asset_ingestion.attempts` incremented by exactly one per T11c call
  (`test/workflow/t08-t12.class5...` "repeat trigger" coverage), never by an
  automatic retry.
- Zero additional `VideoProvider.submit` calls recorded against the mock in
  `FF-32`'s own integration proof — the same guarantee holds in production
  because the code path is identical.
