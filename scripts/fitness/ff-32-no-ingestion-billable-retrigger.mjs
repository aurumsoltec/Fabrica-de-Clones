#!/usr/bin/env node
/**
 * FF-32 — An ingestion failure never causes a billable re-render.
 * fitness-functions.md FF-32 · ADR-0034 · P11.10
 *
 * Usage: node scripts/fitness/ff-32-no-ingestion-billable-retrigger.mjs [--root <dir>]
 */

import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkNoIngestionBillableRetrigger } from './lib/no-ingestion-billable-retrigger.mjs';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const ROOT =
  rootFlag !== -1 && argv[rootFlag + 1]
    ? argv[rootFlag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const violations = checkNoIngestionBillableRetrigger(ROOT);

console.log(`FF-32  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('FF-32 PASS — no ingestion/reconciliation path resubmits a render or reverses a commit.');
  process.exit(0);
}

console.error('\nFF-32 FAIL — a billable re-render or commit reversal path was found:\n');
for (const v of violations) console.error(`  [${v.rule}] ${v.message}`);
console.error('');
process.exit(1);
