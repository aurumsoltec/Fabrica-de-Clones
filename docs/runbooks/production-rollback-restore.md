# Runbook — Production rollback and database restore

- **Owner/action**: on-call engineer, escalate to engineering lead for a
  database restore
- **Not alarm-triggered** — invoked by an on-call decision (e.g., following
  `api-5xx-rate.md`) or a scheduled drill. `aws-topology.md` §4: "Restore
  drills are a scheduled operational exercise, not an assumption" — this
  runbook is what that exercise follows.

## 1. Deploy rollback

### Signal / when to use

A recent deploy correlates with a regression (elevated 5xx, latency, or a
functional defect) and a forward fix is not immediately available.

### Impact

None beyond the rollback window itself: every process is stateless
(`NFR-11`), so a rollback is a pure image swap, not a data operation.

### Procedure

1. `aws-topology.md` §3: "pull new image, health-check, cut over, keep
   previous image for rollback" — the previous image is already retained in
   ECR, tagged by the previous commit SHA (`cicd.md` §3).
2. Deploy the previous image tag through the same cutover mechanism used
   for a forward deploy (`scripts/deploy/deploy.mjs`,
   `scripts/deploy/lib/cutover.mjs`) — health-check before cutover, exactly
   as a forward deploy does.
3. Confirm the running commit SHA on `/api/v1/health` matches the rolled-
   back version.

### Verification

- The regression's symptom (elevated error rate, latency, or the specific
  defect) clears.
- `GET /health` reports the expected (previous) `commitSha`.

## 2. Database restore (PITR)

### Signal / when to use

Data corruption, an unrecoverable destructive migration, or a scheduled
restore drill. **This is destructive to any writes after the restore
point** — never performed without engineering-lead sign-off outside a
drill.

### Impact

Every write after the chosen restore point is lost. `aws-topology.md` §4:
RDS PostgreSQL with automated backups and point-in-time recovery,
per-environment retention.

### Procedure

1. Identify the restore point (a timestamp just before the corrupting
   event, or — for a drill — any recent point).
2. Restore RDS to a **new** instance via PITR (never in place) — this keeps
   the current (possibly corrupted) instance available for forensic
   comparison until the restore is confirmed good.
3. Run `packages/database/src/migrate.ts`'s forward migrations against the
   restored instance if it predates the current schema —
   `snapshot-restore.integration.test.ts` is the exact proof this path
   works: "forward migration runs cleanly against a restored snapshot",
   "re-running migrations on a restored snapshot is a no-op", "every
   client-owned table carries RLS enabled and forced after migration".
4. Cut connection strings over to the restored instance only after
   verification (below) passes.
5. Decommission the old instance only after the new one has run cleanly
   for an agreed observation period.

### Verification

- The restored instance's schema matches `runMigrations`'s expected state
  exactly (checksum-verified, per `migrate.ts`'s own discipline).
- FF-01 (every client-owned table has tenancy + RLS) passes against the
  restored instance.
- A sample of known-good rows from before the incident are present and
  correct.

## Drill record

**No restore drill and no production rollback have been exercised against
a live environment yet.** `P17`'s staging environment is the prerequisite
(external gate, tracked in `P16.10`'s launch register). This runbook's
procedures are code-complete and proven against the ephemeral-Postgres
harness (`snapshot-restore.integration.test.ts`) and the deploy/cutover
integration tests (`test/deploy/`), not yet by a live rehearsal — recorded
here honestly rather than claimed.
