#!/usr/bin/env node
/**
 * FF-16 — Dashboards never call providers synchronously (static half).
 * fitness-functions.md FF-16 · performance.md §4 · P14.07
 *
 * Usage: node scripts/fitness/ff-16-performance-no-provider-call.mjs [--root <dir>]
 */

import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPerformanceNoProviderCall } from './lib/performance-no-provider-call.mjs';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const ROOT =
  rootFlag !== -1 && argv[rootFlag + 1]
    ? argv[rootFlag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const violations = checkPerformanceNoProviderCall(ROOT);

console.log(`FF-16  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('FF-16 PASS (static half) — modules/performance never imports @vyra/providers.');
  process.exit(0);
}

console.error('\nFF-16 FAIL — the performance module reaches a provider:\n');
for (const v of violations) console.error(`  [${v.rule}] ${v.message}`);
console.error('');
process.exit(1);
