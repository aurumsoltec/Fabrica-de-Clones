#!/usr/bin/env node
/**
 * P16.08 AC-1/AC-2/AC-4 — dashboard-inventory: all six observability.md §5
 * dashboards exist, every custom-namespace widget metric is in
 * METRIC_CATALOG, and no widget draws a target-line annotation.
 *
 * Usage: node scripts/infra/check-dashboard-inventory.mjs [--root <dashboardsModuleDir>] [--repo <repoRoot>]
 */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDashboardInventory, OBSERVABILITY_MD_DASHBOARDS } from './lib/dashboard-inventory.mjs';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const repoFlag = argv.indexOf('--repo');
const DEFAULT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DASHBOARDS_DIR = rootFlag !== -1 && argv[rootFlag + 1] ? argv[rootFlag + 1] : join(DEFAULT_ROOT, 'infra', 'modules', 'dashboards');
const REPO_ROOT = repoFlag !== -1 && argv[repoFlag + 1] ? argv[repoFlag + 1] : DEFAULT_ROOT;

const { ok, violations } = checkDashboardInventory(DASHBOARDS_DIR, REPO_ROOT);

console.log(`dashboard-inventory  expected=${OBSERVABILITY_MD_DASHBOARDS.length}  violations=${violations.length}`);

if (ok) {
  console.log('dashboard-inventory PASS — all six observability.md §5 dashboards exist, every widget metric is real, no target lines.');
  process.exit(0);
}

console.error('\ndashboard-inventory FAIL:\n');
for (const v of violations) console.error(`  ${v}`);
console.error('');
process.exit(1);
