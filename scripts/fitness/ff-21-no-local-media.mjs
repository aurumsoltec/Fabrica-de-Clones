#!/usr/bin/env node
/**
 * FF-21 — No media persists on the local filesystem.
 * fitness-functions.md FF-21 · NFR-11 · P11.09
 *
 * Usage: node scripts/fitness/ff-21-no-local-media.mjs [--root <dir>]
 */

import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkNoLocalMedia } from './lib/no-local-media.mjs';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const ROOT =
  rootFlag !== -1 && argv[rootFlag + 1]
    ? argv[rootFlag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const violations = checkNoLocalMedia(ROOT);

console.log(`FF-21  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('FF-21 PASS — no local-disk write path in the media pipeline.');
  process.exit(0);
}

console.error('\nFF-21 FAIL — local-disk media write path(s) found:\n');
for (const v of violations) console.error(`  [${v.rule}] ${v.message}`);
console.error('');
process.exit(1);
