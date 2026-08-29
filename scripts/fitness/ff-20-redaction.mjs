#!/usr/bin/env node
/**
 * FF-20 — Logs never contain sensitive material (static half).
 * fitness-functions.md FF-20 · observability.md §1 · P16.07
 *
 * The redaction-correctness proof is `packages/observability/test/
 * redaction.test.ts`, run by `pnpm test`. This script is the static half:
 * no `console.*` outside `packages/observability`, and no logger call site
 * passing a raw request/response body.
 *
 * Usage: node scripts/fitness/ff-20-redaction.mjs [--root <dir>]
 */

import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkRedactionGuard } from './lib/redaction-guard.mjs';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const ROOT =
  rootFlag !== -1 && argv[rootFlag + 1]
    ? argv[rootFlag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const violations = checkRedactionGuard(ROOT);

console.log(`FF-20  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('FF-20 PASS — no console.* outside packages/observability, no raw body passed to a logger call.');
  process.exit(0);
}

console.error('\nFF-20 FAIL:\n');
for (const v of violations) console.error(`  [${v.rule}] ${v.message}`);
console.error('');
process.exit(1);
