# Runbook — Committed generation without ingested asset

- **Alarm**: `observability.md` §4 "Committed generation without ingested
  asset" (age > threshold, **high**, RISK-19)
- **Owner/action**: on-call engineer

## Signal

`ingestion.committed_without_asset.count` (P16.01) > 0 — a
`generation_attempt` has a committed usage entry (T11 fired) but has not
reached a `media_asset` row (T11a) within the configured age threshold.

## Impact

This is the earliest warning for the exact condition
`ingestion-recovery.md` handles once it has fully failed
(`BLOCKED(ingestion_failed)`): usage is already billed, and the asset is not
yet safely in VYRA storage. Catching it here, before the retry budget is
exhausted, is strictly better than waiting for the harder failure mode.

## Diagnosis

1. Identify the attempt(s) contributing to the count and their current
   `asset_ingestion.state` (`pending` or `retrying`).
2. Check whether ingestion is actively retrying and simply slow (network,
   large asset) versus stuck (no progress across multiple checks).

## Safe remediation

- **Actively retrying, just slow**: no action needed; this often resolves
  before the retry budget exhausts and before `ingestion-recovery.md`'s
  alarm would even fire.
- **Stuck with no progress**: investigate the same causes
  `ingestion-recovery.md` diagnoses (S3 permissions, network path, provider
  asset reachability) *before* the retry budget exhausts — fixing the root
  cause here can let the existing automatic retries succeed without ever
  needing operator intervention (T11c).

## Rollback/escalation

- Same guard as `ingestion-recovery.md`: never create a new
  `GenerationAttempt` to "fix" this — the commit is already final and the
  only sanctioned recovery is the ingestion retry path itself (FF-32, G-5).
- If the item reaches `BLOCKED(ingestion_failed)` before this is resolved,
  proceed to `ingestion-recovery.md`.

## Verification

- `ingestion.committed_without_asset.count` returns to 0 (the attempt
  reached `QA` via T11a) without ever reaching `BLOCKED(ingestion_failed)`.
