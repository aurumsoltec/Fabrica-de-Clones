#!/usr/bin/env node
/**
 * FF-05 — Vector retrieval filters tenancy in SQL.
 * fitness-functions.md FF-05 · P9.05, P9.10
 *
 * Fails when a `<=>` (pgvector distance) query is found with no `tenant_id`
 * predicate in the same statement.
 * Usage: node scripts/fitness/ff-05-vector-tenancy.mjs [--root <dir>]
 */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeVectorTenancy } from './lib/vector-tenancy.mjs';

const argv = process.argv.slice(2);
const flag = argv.indexOf('--root');
const ROOT =
  flag !== -1 && argv[flag + 1]
    ? argv[flag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const violations = analyzeVectorTenancy(ROOT);

console.log(`FF-05  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('FF-05 PASS — every vector query filters tenant_id in the same statement.');
  process.exit(0);
}

console.error('\nFF-05 FAIL — vector retrieval must filter tenancy in SQL (fitness-functions.md FF-05):\n');
for (const item of violations) console.error(`  - ${item.message}`);
console.error('');
process.exit(1);
