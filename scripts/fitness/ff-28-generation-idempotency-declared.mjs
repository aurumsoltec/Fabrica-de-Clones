#!/usr/bin/env node
/**
 * FF-28 — every generation path declares an idempotency key enforced by a
 * real unique index (P7.09). See `lib/generation-idempotency.mjs`.
 *
 * Not to be confused with `ff-28-token-lint.mjs` (registered as `token-lint`
 * in `run-all.mjs`) — that is P18.01's design-token linter, an unrelated
 * check that happens to share the FF-28 filename prefix from an earlier
 * epic's numbering. This script is the real FF-28.
 */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkGenerationIdempotency } from './lib/generation-idempotency.mjs';

const argv = process.argv.slice(2);
const flag = argv.indexOf('--root');
const ROOT =
  flag !== -1 && argv[flag + 1] ? argv[flag + 1] : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const REGISTRY = join(ROOT, 'packages', 'contracts', 'src', 'generation', 'generation-paths.ts');
const violations = checkGenerationIdempotency(REGISTRY);

console.log(`FF-28  generation paths checked  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('FF-28 PASS — every declared generation path names an enforced idempotency surface.');
  process.exit(0);
}

console.error('\nFF-28 FAIL — generation path(s) with no enforced idempotency key:\n');
for (const v of violations) {
  console.error(`  [${v.rule}] ${v.message}`);
}
process.exit(1);
