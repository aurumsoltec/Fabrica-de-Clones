#!/usr/bin/env node
/**
 * FF-07 — All consumption is derived from the ledger.
 * fitness-functions.md FF-07 · usage-ledger.md §1 · ADR-0018 · P6.08
 *
 * Runs the static parts of FF-07: (a) no mutable-balance-shaped assignment
 * outside a marked cache projection, and (b) the usage_commit_once unique
 * index exists in the migrations. Part (c), the ledger-fold property test,
 * runs under `pnpm test` (`packages/database/test/ledger-fold.test.ts`) — a
 * property test is not a filesystem scan and does not belong in this stage.
 *
 * Usage: node scripts/fitness/ff-07-ledger-authority.mjs [--root <dir>]
 */

import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkLedgerAuthority } from './lib/ledger-authority.mjs';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const ROOT =
  rootFlag !== -1 && argv[rootFlag + 1]
    ? argv[rootFlag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const violations = checkLedgerAuthority(ROOT);

console.log(`FF-07  root=${ROOT}  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('FF-07 PASS — no mutable balance is authoritative; usage_commit_once exists.');
  process.exit(0);
}

console.error('\nFF-07 FAIL — FR-UC05 / ADR-0018 violation(s):\n');
for (const v of violations) {
  console.error(`  [${v.rule}] ${v.message}`);
}
console.error(
  '\nRemaining capacity must be a fold over usage_ledger_entry (usage-ledger.md §1), never a ' +
    'stored column or variable treated as authoritative.\n',
);
process.exit(1);
