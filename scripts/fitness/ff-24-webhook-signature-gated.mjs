#!/usr/bin/env node
/**
 * FF-24 (static half) — every webhook route verifies signature and dedupes
 * (P7.08). The live-schema half (the unique index actually exists) runs as
 * an integration test (`packages/database/test/ff-24.integration.test.ts`),
 * the same split FF-01 uses.
 */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkWebhookRouteStructure } from './lib/webhook-route-structure.mjs';

const argv = process.argv.slice(2);
const flag = argv.indexOf('--root');
const ROOT =
  flag !== -1 && argv[flag + 1] ? argv[flag + 1] : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const API_SRC = join(ROOT, 'apps', 'api', 'src');
const violations = checkWebhookRouteStructure(API_SRC);

console.log(`FF-24  routes checked  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('FF-24 PASS — every webhook route verifies signature before it dedupes.');
  process.exit(0);
}

console.error('\nFF-24 FAIL — webhook route(s) not signature-gated or not deduped:\n');
for (const v of violations) {
  console.error(`  [${v.rule}] ${v.message}`);
}
process.exit(1);
