#!/usr/bin/env node
/**
 * FF-27 — Prompt injection is contained (static half).
 * fitness-functions.md FF-27 · intelligence-engine.md §4.1 · P10.09
 *
 * The dynamic half (a corpus of injection payloads asserted to stay in the
 * data region) runs as `test/security/ff-27.test.mjs` under `pnpm
 * test:integration` — this script is the static half only, wired into the
 * fitness-function stage established by P1.06.
 *
 * Usage: node scripts/fitness/ff-27-prompt-injection-containment.mjs [--root <dir>]
 */

import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPromptInjectionContainment } from './lib/prompt-injection-containment.mjs';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const ROOT =
  rootFlag !== -1 && argv[rootFlag + 1]
    ? argv[rootFlag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const violations = checkPromptInjectionContainment(ROOT);

console.log(`FF-27  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('FF-27 PASS (static half) — every prompt is assembled through the sanctioned context builder.');
  process.exit(0);
}

console.error('\nFF-27 FAIL — prompt assembly outside the sanctioned builder:\n');
for (const v of violations) console.error(`  [${v.rule}] ${v.message}`);
console.error('');
process.exit(1);
