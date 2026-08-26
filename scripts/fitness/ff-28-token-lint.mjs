#!/usr/bin/env node
/**
 * Token lint — VYRA_PRODUCT_EXPERIENCE.md §4.1, §23.6 (P18.01).
 *
 * Fails on a raw colour, a primitive-token reference from a component, an
 * off-scale length, or a breach of the §4.5 accent budget.
 */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeTokens } from './lib/token-lint.mjs';

const argv = process.argv.slice(2);
const flag = argv.indexOf('--root');
const ROOT =
  flag !== -1 && argv[flag + 1]
    ? argv[flag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const violations = analyzeTokens(ROOT);
console.log(`token-lint  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('token-lint PASS — no raw colour, primitive reference or off-scale length.');
  process.exit(0);
}

console.error('\ntoken-lint FAIL — VYRA_PRODUCT_EXPERIENCE.md §4.1:\n');
const byRule = violations.reduce((a, v) => { (a[v.rule] ??= []).push(v); return a; }, {});
for (const [rule, items] of Object.entries(byRule)) {
  console.error(`  [${rule}] ${items.length}`);
  for (const i of items) console.error(`    - ${i.message}`);
}
console.error('');
process.exit(1);
