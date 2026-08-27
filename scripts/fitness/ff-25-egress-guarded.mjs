#!/usr/bin/env node
/**
 * FF-25 — SSRF/egress controls hold on every outbound fetch path.
 * fitness-functions.md FF-25 · P9.06, P9.10
 *
 * Fails when a raw network call is found outside the egress guard itself.
 * Usage: node scripts/fitness/ff-25-egress-guarded.mjs [--root <dir>]
 */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeEgressIsolation } from './lib/egress-isolation.mjs';

const argv = process.argv.slice(2);
const flag = argv.indexOf('--root');
const ROOT =
  flag !== -1 && argv[flag + 1]
    ? argv[flag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const violations = analyzeEgressIsolation(ROOT);

console.log(`FF-25  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('FF-25 PASS — every outbound fetch path goes through the egress guard.');
  process.exit(0);
}

console.error('\nFF-25 FAIL — outbound fetches must go through the egress guard (fitness-functions.md FF-25):\n');
for (const item of violations) console.error(`  - ${item.message}`);
console.error('');
process.exit(1);
