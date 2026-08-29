#!/usr/bin/env node
/**
 * ADR-0035 / P24.06 bundle boundary — CI entry point (`pnpm fitness`).
 */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBundleBoundary } from './lib/bundle-boundary.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');

const violations = checkBundleBoundary(ROOT);

if (violations.length > 0) {
  process.stderr.write('Bundle boundary FAILED — a heavy family (chart/grid/editor/player/drag/calendar) leaked past its subpath (ADR-0035):\n\n');
  for (const v of violations) {
    process.stderr.write(`  ${v.message}\n`);
  }
  process.exit(1);
}

process.stdout.write('Bundle boundary PASSED — the light barrel stays light, every heavy family is imported through its own subpath.\n');
