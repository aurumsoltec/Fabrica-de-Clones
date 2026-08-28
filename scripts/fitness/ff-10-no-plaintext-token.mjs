#!/usr/bin/env node
/**
 * FF-10 — Every social token is encrypted at rest (static half).
 * fitness-functions.md FF-10 · security-architecture.md §5 · P13.11
 *
 * Usage: node scripts/fitness/ff-10-no-plaintext-token.mjs [--root <dir>]
 */

import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkNoPlaintextToken } from './lib/no-plaintext-token.mjs';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const ROOT =
  rootFlag !== -1 && argv[rootFlag + 1]
    ? argv[rootFlag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const violations = checkNoPlaintextToken(ROOT);

console.log(`FF-10  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('FF-10 PASS (static half) — social_connection exposes only *_ciphertext bytea columns.');
  process.exit(0);
}

console.error('\nFF-10 FAIL — a plaintext token column was found:\n');
for (const v of violations) console.error(`  [${v.rule}] ${v.message}`);
console.error('');
process.exit(1);
