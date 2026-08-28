#!/usr/bin/env node
/**
 * FF-30 — Consent is enforced before every generation.
 * fitness-functions.md FF-30 · security-architecture.md §11 · P5.07
 *
 * Fails when a `@GenerationEntryPoint(...)`-marked method declares no
 * `@ConsentGuarded()` beside it.
 * Usage: node scripts/fitness/ff-30-consent-guard.mjs [--root <dir>]
 */

import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeGenerationEntryPoints } from './lib/generation-entry-point.mjs';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const ROOT =
  rootFlag !== -1 && argv[rootFlag + 1]
    ? argv[rootFlag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const { entryPoints, violations } = analyzeGenerationEntryPoints(ROOT);

console.log(`FF-30  entryPoints=${entryPoints.length}  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('FF-30 PASS — every generation entry point declares the consent guard.');
  process.exit(0);
}

console.error('\nFF-30 FAIL — generation entry point(s) with no declared consent guard:\n');
for (const v of violations) console.error(`  - ${v.message}`);
console.error('');
process.exit(1);
