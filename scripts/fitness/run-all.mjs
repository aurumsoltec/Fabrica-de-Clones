#!/usr/bin/env node
/**
 * `pnpm fitness` — the CI `security/static` stage entry point (cicd.md §1).
 *
 * fitness-functions.md: "all functions run in the CI security/static stage via
 * `pnpm fitness`. Any failure fails the build."
 *
 * Every check runs even when an earlier one fails, so one pipeline run reports
 * every architectural regression rather than only the first.
 */

import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');

/** The registered fitness functions. Add a story's function here, never inline. */
const CHECKS = [
  {
    id: 'FF-04',
    title: 'Module dependency graph is a DAG with declared edges only',
    story: 'P1.03',
    command: [process.execPath, [join(HERE, 'ff-04-dependency-graph.mjs')]],
  },
  {
    id: 'FF-04/depcruise',
    title: 'Structural boundary rules (dependency-cruiser)',
    story: 'P1.03',
    command: ['pnpm', ['exec', 'depcruise', '--config', '.dependency-cruiser.cjs', 'apps', 'packages']],
  },
  {
    id: 'FF-19',
    title: 'No secret is committed',
    story: 'P1.07',
    command: [process.execPath, [join(HERE, 'ff-19-no-committed-secret.mjs')]],
  },
  {
    id: 'FF-22',
    title: 'No string-built SQL',
    story: 'P2.09',
    command: [process.execPath, [join(HERE, 'ff-22-no-string-built-sql.mjs')]],
  },
  {
    id: 'FF-02/03/13',
    title: 'Provider isolation and limits-as-configuration',
    story: 'P4.07, P4.08',
    command: [process.execPath, [join(HERE, 'ff-02-03-13-provider-isolation.mjs')]],
  },
  {
    id: 'FF-24',
    title: 'Every webhook route verifies signature before it dedupes (static half)',
    story: 'P7.08',
    command: [process.execPath, [join(HERE, 'ff-24-webhook-signature-gated.mjs')]],
  },
  {
    id: 'FF-05',
    title: 'Vector retrieval filters tenancy in SQL (static half)',
    story: 'P9.05, P9.10',
    command: [process.execPath, [join(HERE, 'ff-05-vector-tenancy.mjs')]],
  },
  {
    id: 'FF-25',
    title: 'SSRF/egress controls hold on every outbound fetch path',
    story: 'P9.06, P9.10',
    command: [process.execPath, [join(HERE, 'ff-25-egress-guarded.mjs')]],
  },
  {
    id: 'FF-26',
    title: 'Upload validation is applied on every upload route',
    story: 'P9.07, P9.10',
    command: [process.execPath, [join(HERE, 'ff-26-upload-validated.mjs')]],
  },
  {
    id: 'FF-28',
    title: 'Every generation path declares an enforced idempotency key',
    story: 'P7.09',
    command: [process.execPath, [join(HERE, 'ff-28-generation-idempotency-declared.mjs')]],
  },
  {
    id: 'token-lint',
    title: 'Design tokens: no raw colour, primitive reference or off-scale length',
    story: 'P18.01',
    command: [process.execPath, [join(HERE, 'ff-28-token-lint.mjs')]],
  },
  {
    id: 'FF-18',
    title: 'OpenAPI matches the contracts',
    story: 'P1.10',
    command: [process.execPath, [join(HERE, 'ff-18-openapi-matches-contracts.mjs')]],
  },
  {
    id: 'FF-17',
    title: 'Every administrative route is authorized server-side',
    story: 'P3.07',
    command: [process.execPath, [join(HERE, 'ff-17-route-manifest.mjs')]],
  },
  {
    id: 'FF-23',
    title: 'Authentication hardening is present',
    story: 'P3.10',
    command: [process.execPath, [join(HERE, 'ff-23-auth-hardening.mjs')]],
  },
  {
    id: 'FF-30',
    title: 'Consent is enforced before every generation',
    story: 'P5.07',
    command: [process.execPath, [join(HERE, 'ff-30-consent-guard.mjs')]],
  },
  {
    id: 'FF-12',
    title: 'No mechanism bypasses provider voice verification',
    story: 'P5.08',
    command: [process.execPath, [join(HERE, 'ff-12-voice-verification.mjs')]],
  },
  {
    id: 'FF-07',
    title: 'All consumption is derived from the ledger (static parts)',
    story: 'P6.08',
    command: [process.execPath, [join(HERE, 'ff-07-ledger-authority.mjs')]],
  },
  {
    id: 'FF-06',
    title: 'content_item.state changes only via the workflow engine',
    story: 'P8.11',
    command: [process.execPath, [join(HERE, 'ff-06-content-item-write-authority.mjs')]],
  },
  {
    id: 'FF-09',
    title: 'No model identifier appears outside configuration',
    story: 'P10.08',
    command: [process.execPath, [join(HERE, 'ff-09-model-identifier-isolation.mjs')]],
  },
  {
    id: 'FF-27',
    title: 'Prompt injection is contained (static half)',
    story: 'P10.09',
    command: [process.execPath, [join(HERE, 'ff-27-prompt-injection-containment.mjs')]],
  },
  {
    id: 'FF-21',
    title: 'No media persists on the local filesystem',
    story: 'P11.09',
    command: [process.execPath, [join(HERE, 'ff-21-no-local-media.mjs')]],
  },
  {
    id: 'FF-32',
    title: 'An ingestion failure never causes a billable re-render',
    story: 'P11.10',
    command: [process.execPath, [join(HERE, 'ff-32-no-ingestion-billable-retrigger.mjs')]],
  },
  {
    id: 'FF-33',
    title: 'VYRA QA cannot be skipped by a client approval setting (static half)',
    story: 'P12.05',
    command: [process.execPath, [join(HERE, 'ff-33-qa-not-skippable.mjs')]],
  },
  {
    id: 'FF-10',
    title: 'Every social token is encrypted at rest (static half)',
    story: 'P13.11',
    command: [process.execPath, [join(HERE, 'ff-10-no-plaintext-token.mjs')]],
  },
  {
    id: 'FF-15',
    title: 'AI disclosure is never suppressed (static third)',
    story: 'P13.09',
    command: [process.execPath, [join(HERE, 'ff-15-ai-disclosure-not-suppressed.mjs')]],
  },
  {
    id: 'FF-29',
    title: 'Publication is authorized and deduplicated (static half)',
    story: 'P13.12',
    command: [process.execPath, [join(HERE, 'ff-29-publication-deduplicated.mjs')]],
  },
  {
    id: 'FF-16',
    title: 'Dashboards never call providers synchronously (static half)',
    story: 'P14.07',
    command: [process.execPath, [join(HERE, 'ff-16-performance-no-provider-call.mjs')]],
  },
  {
    id: 'FF-20',
    title: 'Logs never contain sensitive material (static half)',
    story: 'P16.07',
    command: [process.execPath, [join(HERE, 'ff-20-redaction.mjs')]],
  },
  {
    id: 'FF-31',
    title: 'Retention policies exist for every retained dataset',
    story: 'P16.04',
    command: [process.execPath, [join(HERE, 'ff-31-retention.mjs')]],
  },
  {
    id: 'Portal-vocab',
    title: 'No provider/model/queue/job/engine vocabulary renders in the Portal',
    story: 'P21.01',
    command: [process.execPath, [join(HERE, 'portal-vocabulary-lint.mjs')]],
  },
  {
    id: 'Portal-coverage',
    title: 'Every Portal §31 blueprint has an implemented loading/empty/error/denied state',
    story: 'P21.11',
    command: [process.execPath, [join(HERE, 'portal-blueprint-coverage.mjs')]],
  },
  {
    id: 'Bundle-boundary',
    title: 'The light @vyra/ui barrel stays light; every heavy family is imported through its own subpath',
    story: 'ADR-0035/P24.06',
    command: [process.execPath, [join(HERE, 'bundle-boundary.mjs')]],
  },
];

const results = [];

for (const check of CHECKS) {
  const [bin, args] = check.command;
  process.stdout.write(`\n──── ${check.id} — ${check.title} (${check.story})\n`);
  const run = spawnSync(bin, args, { cwd: ROOT, stdio: 'inherit', shell: false });
  const ok = run.status === 0;
  results.push({ ...check, ok, status: run.status });
}

const failed = results.filter((r) => !r.ok);

process.stdout.write('\n════ fitness summary\n');
for (const r of results) {
  process.stdout.write(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.id.padEnd(16)} ${r.title}\n`);
}

if (failed.length > 0) {
  process.stderr.write(
    `\nfitness FAILED — ${failed.length} of ${results.length} check(s) red: ${failed
      .map((f) => f.id)
      .join(', ')}\n`,
  );
  process.exit(1);
}

process.stdout.write(`\nfitness PASSED — ${results.length} check(s) green.\n`);
