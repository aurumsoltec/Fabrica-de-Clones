#!/usr/bin/env node
/**
 * FF-06 — content_item.state changes only via the workflow engine.
 * fitness-functions.md FF-06 · workflows-state-machines.md §1 · I-CT1 · P8.11
 *
 * Usage: node scripts/fitness/ff-06-content-item-write-authority.mjs [--root <dir>]
 */

import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkContentItemWriteAuthority } from './lib/content-item-write-authority.mjs';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const ROOT =
  rootFlag !== -1 && argv[rootFlag + 1]
    ? argv[rootFlag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const violations = checkContentItemWriteAuthority(ROOT);

console.log(`FF-06  root=${ROOT}  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('FF-06 PASS — content_item.state is written only by the workflow engine.');
  process.exit(0);
}

console.error('\nFF-06 FAIL — I-CT1 violation(s), naming the write:\n');
for (const v of violations) {
  console.error(`  [${v.rule}] ${v.message}`);
}
console.error('');
process.exit(1);
