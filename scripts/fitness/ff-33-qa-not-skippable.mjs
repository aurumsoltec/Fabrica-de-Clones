#!/usr/bin/env node
/**
 * FF-33 — VYRA QA cannot be skipped by a client approval setting.
 * fitness-functions.md FF-33 · workflows-state-machines.md §2.5 · P12.05
 *
 * The dynamic half (the MANUAL/AUTO × QA-record matrix, and "every item
 * that reaches READY has a human QARecord.reviewerId") runs as
 * `apps/api/test/workflow/ff-33-qa-not-skippable.integration.test.ts` under
 * `pnpm test:integration` — this script is the static half only.
 *
 * Usage: node scripts/fitness/ff-33-qa-not-skippable.mjs [--root <dir>]
 */

import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkQaNotSkippable } from './lib/qa-not-skippable.mjs';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const ROOT =
  rootFlag !== -1 && argv[rootFlag + 1]
    ? argv[rootFlag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const violations = checkQaNotSkippable(ROOT);

console.log(`FF-33  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('FF-33 PASS (static half) — T13\'s guard never references the client approval policy.');
  process.exit(0);
}

console.error('\nFF-33 FAIL — T13 reads a client-approval-policy symbol:\n');
for (const v of violations) console.error(`  [${v.rule}] ${v.message}`);
console.error('');
process.exit(1);
