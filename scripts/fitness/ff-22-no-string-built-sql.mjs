#!/usr/bin/env node
/**
 * FF-22 — No string-built SQL.
 * fitness-functions.md FF-22 · P2.09
 *
 * Fails when an interpolated query is found outside the allowlist.
 * Usage: node scripts/fitness/ff-22-no-string-built-sql.mjs [--root <dir>]
 */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeSqlSafety, RAW_SQL_ALLOWLIST } from './lib/sql-safety.mjs';

const argv = process.argv.slice(2);
const flag = argv.indexOf('--root');
const ROOT =
  flag !== -1 && argv[flag + 1]
    ? argv[flag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const violations = analyzeSqlSafety(ROOT);

console.log(
  `FF-22  allowlisted=${RAW_SQL_ALLOWLIST.length}  violations=${violations.length}`,
);

if (violations.length === 0) {
  console.log('FF-22 PASS — all SQL is parameterised.');
  process.exit(0);
}

console.error('\nFF-22 FAIL — SQL must be parameterised (fitness-functions.md FF-22):\n');
const byRule = violations.reduce((acc, v) => {
  (acc[v.rule] ??= []).push(v);
  return acc;
}, {});
for (const [rule, items] of Object.entries(byRule)) {
  console.error(`  [${rule}] ${items.length}`);
  for (const item of items) console.error(`    - ${item.message}`);
}
console.error('');
process.exit(1);
