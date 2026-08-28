#!/usr/bin/env node
/**
 * FF-09 — No model identifier appears outside configuration.
 * fitness-functions.md FF-09 · intelligence-engine.md §3 · P10.08
 *
 * Usage: node scripts/fitness/ff-09-model-identifier-isolation.mjs [--root <dir>]
 */

import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkModelIdentifierIsolation } from './lib/model-identifier-isolation.mjs';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const ROOT =
  rootFlag !== -1 && argv[rootFlag + 1]
    ? argv[rootFlag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const violations = checkModelIdentifierIsolation(ROOT);

console.log(`FF-09  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('FF-09 PASS — no model identifier outside configuration.');
  process.exit(0);
}

console.error('\nFF-09 FAIL — model identifier(s) outside configuration:\n');
for (const v of violations) console.error(`  [${v.rule}] ${v.message}`);
console.error('');
process.exit(1);
