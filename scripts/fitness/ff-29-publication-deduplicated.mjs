#!/usr/bin/env node
/**
 * FF-29 — Publication is authorized and deduplicated (static half).
 * fitness-functions.md FF-29 · threat-model.md T-17 · P13.12
 *
 * Usage: node scripts/fitness/ff-29-publication-deduplicated.mjs [--root <dir>]
 */

import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPublicationDeduplicated } from './lib/publication-deduplicated.mjs';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const ROOT =
  rootFlag !== -1 && argv[rootFlag + 1]
    ? argv[rootFlag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const violations = checkPublicationDeduplicated(ROOT);

console.log(`FF-29  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('FF-29 PASS (static half) — the partial unique index on scheduled_publication is declared.');
  process.exit(0);
}

console.error('\nFF-29 FAIL — the deduplication index is missing:\n');
for (const v of violations) console.error(`  [${v.rule}] ${v.message}`);
console.error('');
process.exit(1);
