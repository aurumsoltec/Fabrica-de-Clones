#!/usr/bin/env node
/**
 * FF-15 — AI disclosure is never suppressed (static third).
 * fitness-functions.md FF-15 · social-publishing.md §3.2 · P13.09
 *
 * Usage: node scripts/fitness/ff-15-ai-disclosure-not-suppressed.mjs [--root <dir>]
 */

import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkAiDisclosureNotSuppressed } from './lib/ai-disclosure-not-suppressed.mjs';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const ROOT =
  rootFlag !== -1 && argv[rootFlag + 1]
    ? argv[rootFlag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const violations = checkAiDisclosureNotSuppressed(ROOT);

console.log(`FF-15  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('FF-15 PASS (static third) — no AI-disclosure-suppression config key found.');
  process.exit(0);
}

console.error('\nFF-15 FAIL — an AI-disclosure-suppression key was found:\n');
for (const v of violations) console.error(`  [${v.rule}] ${v.message}`);
console.error('');
process.exit(1);
