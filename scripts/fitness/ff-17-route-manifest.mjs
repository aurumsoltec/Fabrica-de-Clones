#!/usr/bin/env node
/**
 * FF-17 — Every administrative route is authorized server-side.
 * fitness-functions.md FF-17 · security-architecture.md §2 · P3.07
 *
 * Fails when a route (apps/api controller handler or apps/web route.ts
 * export) declares no guard.
 * Usage: node scripts/fitness/ff-17-route-manifest.mjs [--root <dir>]
 */

import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildManifest } from './lib/route-manifest.mjs';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const ROOT =
  rootFlag !== -1 && argv[rootFlag + 1]
    ? argv[rootFlag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const { routes, violations } = buildManifest(ROOT);

console.log(`FF-17  routes=${routes.length}  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('FF-17 PASS — every route declares a guard.');
  process.exit(0);
}

console.error('\nFF-17 FAIL — route(s) with no declared guard:\n');
for (const v of violations) console.error(`  - ${v.message}`);
console.error('');
process.exit(1);
