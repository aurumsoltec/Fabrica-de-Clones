#!/usr/bin/env node
/**
 * FF-31 — Retention policies exist for every retained dataset.
 * fitness-functions.md FF-31 · database-schema.md §5 · P16.04
 *
 * Usage: node scripts/fitness/ff-31-retention.mjs [--root <dir>]
 */

import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkRetentionManifest } from './lib/retention-manifest.mjs';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const ROOT =
  rootFlag !== -1 && argv[rootFlag + 1]
    ? argv[rootFlag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const { ok, violations } = checkRetentionManifest(ROOT);

console.log(`FF-31  violations=${violations.length}`);

if (ok) {
  console.log('FF-31 PASS — every database-schema.md §5 dataset resolves to a retention mechanism.');
  process.exit(0);
}

console.error('\nFF-31 FAIL:\n');
for (const v of violations) console.error(`  ${v}`);
console.error('');
process.exit(1);
