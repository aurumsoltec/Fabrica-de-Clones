#!/usr/bin/env node
/**
 * FF-02, FF-03 and FF-13 — provider isolation and limits (P4.07, P4.08).
 */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeProviderIsolation, providerSdkPackages } from './lib/provider-isolation.mjs';

const argv = process.argv.slice(2);
const flag = argv.indexOf('--root');
const ROOT = flag !== -1 && argv[flag + 1]
  ? argv[flag + 1]
  : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const violations = analyzeProviderIsolation(ROOT);
console.log(
  `FF-02/03/13  sdks=${providerSdkPackages(ROOT).length}  violations=${violations.length}`,
);

if (violations.length === 0) {
  console.log('FF-02/03/13 PASS — no SDK leak, no vendor type in domain, no hard-coded limit.');
  process.exit(0);
}

console.error('\nFF-02/03/13 FAIL — provider isolation breached:\n');
const byRule = violations.reduce((a, v) => { (a[v.rule] ??= []).push(v); return a; }, {});
for (const [rule, items] of Object.entries(byRule)) {
  console.error(`  [${rule}] ${items.length}`);
  for (const i of items) console.error(`    - ${i.message}`);
}
console.error('');
process.exit(1);
