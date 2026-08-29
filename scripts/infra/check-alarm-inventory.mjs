#!/usr/bin/env node
/**
 * P16.02 AC-1 — alarm-inventory: the defined alarm set equals the
 * observability.md §4 table, with no extra and no missing row, and every
 * alarm routes through the severity-appropriate SNS topic (AC-4).
 *
 * Usage: node scripts/infra/check-alarm-inventory.mjs [--root <alarmsModuleDir>]
 */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkAlarmInventory, OBSERVABILITY_MD_ALARMS } from './lib/alarm-inventory.mjs';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const ALARMS_DIR =
  rootFlag !== -1 && argv[rootFlag + 1]
    ? argv[rootFlag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'infra', 'modules', 'alarms');

const { ok, violations, defined } = checkAlarmInventory(ALARMS_DIR);

console.log(`alarm-inventory  expected=${OBSERVABILITY_MD_ALARMS.length}  defined-rows=${new Set(defined.map((d) => d.docRow)).size}  violations=${violations.length}`);

if (ok) {
  console.log('alarm-inventory PASS — every observability.md §4 row is defined, correctly severity-routed, with no extras.');
  process.exit(0);
}

console.error('\nalarm-inventory FAIL:\n');
for (const v of violations) console.error(`  ${v}`);
console.error('');
process.exit(1);
