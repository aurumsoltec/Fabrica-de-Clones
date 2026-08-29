#!/usr/bin/env node
/**
 * P16.03 AC-1/AC-5 — runbook-index: every observability.md §4 alarm
 * resolves to a runbook entry naming an owner action, every runbook carries
 * its required sections, and none contains a committed secret.
 *
 * Usage: node scripts/infra/check-runbook-index.mjs [--root <runbooksDir>]
 */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkRunbookIndex } from './lib/runbook-index.mjs';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const RUNBOOKS_DIR =
  rootFlag !== -1 && argv[rootFlag + 1]
    ? argv[rootFlag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'runbooks');

const { ok, violations } = checkRunbookIndex(RUNBOOKS_DIR);

console.log(`runbook-index  violations=${violations.length}`);

if (ok) {
  console.log('runbook-index PASS — every observability.md §4 alarm resolves to a complete, secret-free runbook.');
  process.exit(0);
}

console.error('\nrunbook-index FAIL:\n');
for (const v of violations) console.error(`  ${v}`);
console.error('');
process.exit(1);
