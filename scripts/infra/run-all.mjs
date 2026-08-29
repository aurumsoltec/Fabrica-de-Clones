#!/usr/bin/env node
/**
 * `pnpm infra:check` — the infra CI lane's static policy gate (P17.01 AC-4).
 *
 * Every check here is static (no Terraform plan, no AWS credential needed),
 * so this runs on every pull request touching `infra/`, not only after a
 * live plan. `terraform fmt -check` / `terraform validate` run alongside
 * this in `.github/workflows/infra.yml`, not duplicated here.
 */
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');

const CHECKS = [
  { id: 'scalability-gate', story: 'P17.01', script: 'check-scalability-gate.mjs', args: ['infra'] },
  { id: 'region', story: 'P17.02', script: 'check-region.mjs', args: ['infra'] },
  { id: 'no-long-lived-credentials', story: 'P17.01', script: 'check-no-long-lived-credentials.mjs', args: ['infra', '.github/workflows'] },
  { id: 'naming-contract', story: 'P17.02', script: 'check-naming-contract.mjs', args: ['infra/modules'] },
  { id: 'separation', story: 'P17.02', script: 'check-separation.mjs', args: ['infra/modules'] },
  { id: 's3-security', story: 'P17.04', script: 'check-s3-security.mjs', args: ['infra'] },
  { id: 'queue-reconciliation', story: 'P17.06', script: 'check-queue-reconciliation.mjs', args: ['.'] },
  { id: 'least-privilege', story: 'P17.07', script: 'check-least-privilege.mjs', args: ['infra'] },
  { id: 'observability-boundary', story: 'P17.12', script: 'check-observability-boundary.mjs', args: ['infra/modules/observability'] },
  { id: 'alarm-inventory', story: 'P16.02', script: 'check-alarm-inventory.mjs', args: ['--root', 'infra/modules/alarms'] },
  { id: 'runbook-index', story: 'P16.03', script: 'check-runbook-index.mjs', args: ['--root', 'docs/runbooks'] },
  { id: 'dashboard-inventory', story: 'P16.08', script: 'check-dashboard-inventory.mjs', args: ['--root', 'infra/modules/dashboards'] },
];

const results = [];
for (const check of CHECKS) {
  process.stdout.write(`\n──── ${check.id} (${check.story})\n`);
  const run = spawnSync(process.execPath, [join(HERE, check.script), ...check.args], { cwd: ROOT, stdio: 'inherit' });
  results.push({ ...check, ok: run.status === 0 });
}

process.stdout.write('\n════ infra check summary\n');
for (const r of results) {
  process.stdout.write(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.id.padEnd(28)} ${r.story}\n`);
}

process.exit(results.every((r) => r.ok) ? 0 : 1);
