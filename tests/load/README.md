# Class 14 — Load suite (P16.09)

`testing-strategy.md` class 14: executed before production launch and
after any gate promotion, verifying NFR-01 (API read P95 < 500ms), NFR-02
(API write P95 < 800ms) and NFR-03 (critical screen < 3s).

## Status

**CODE COMPLETE.** The harness, fixture seeding, scenario set and load
profile (`profile.ts`, OQ-P16-03) are implemented and have been exercised
against a local instance of `apps/api` (`--mode local_preflight`).

**RUNTIME STAGING VERIFICATION BLOCKED.** This suite has not been run
against a real staging environment: no AWS credentials and no staging
target were available in the environment this suite was authored in.
`aws-topology.md` §7 / `P17.11` provision that environment; once it exists,
run:

```
tsx tests/load/run.ts --target https://<staging-host> --database-url <staging-admin-conn> --mode staging
```

A `--mode local_preflight` run against `http://127.0.0.1:<port>` proves the
harness itself is correct — it does **not** satisfy P16.09's AC-3 ("runs
against staging"), and its result file is labeled `local_preflight`,
never `staging`, precisely so it can never be mistaken for that
verification.

## What it does

1. Seeds `profile.ts`'s recorded tenant/internal-user count directly
   against the target database (admin connection — never over HTTP).
2. Logs in as every seeded session — real cookies, real CSRF tokens.
3. Warms up, then drives `profile.durationSeconds` of weighted, randomized
   scenario traffic per session (`lib/scenarios.ts`): Portal dashboard
   reads (calendar, usage, content items — the NFR-03 critical-screen
   proxy), a content-request write path, Studio operational reads
   (queues, QA queue) and a Control operational read (provider health).
4. Records P50/P95/P99 per route class and per scenario, checks them
   against NFR-01/02/03, and writes a full JSON report to `results/`.
5. Tears the fixtures down (unless `--keep-fixtures` is passed).

## Provider safety

Nothing here calls a provider adapter directly — every scenario is a
plain HTTP call the app itself routes through its already-mocked provider
layer. The target process must still be started with `PROVIDER_MODE=mock`
(the default everywhere outside a deliberately authorised live run,
`cicd.md` §2) — this suite does not itself check that flag on the remote
process, the same way `smoke.mjs` does not either.

## A known, adjacent gap this suite does not paper over

Several scheduled reconciliation loops (render/ingestion reconciliation,
outbox relay, provider balance sync, token refresh, publication
dispatcher) are implemented and integration-tested but have no running
process invoking them on their documented cadence in this codebase today
— see the P16 session audit. This load suite exercises the HTTP surface
those loops eventually feed; it does not itself drive the loops, and a
"background processing" scenario is therefore an HTTP read over their
*output* (Studio queue depth), not an invocation of the loop itself.
