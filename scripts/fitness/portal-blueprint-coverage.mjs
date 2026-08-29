#!/usr/bin/env node
/**
 * Portal blueprint state coverage — CI entry point (epic-P21 AC-6/AE6, `pnpm fitness`).
 */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPortalBlueprintCoverage } from './lib/portal-blueprint-coverage.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');

const results = checkPortalBlueprintCoverage(ROOT);
const failing = results.filter((r) => !r.ok);

if (failing.length > 0) {
  process.stderr.write('Portal blueprint coverage FAILED — a §31 blueprint is missing a required state:\n\n');
  for (const r of failing) {
    process.stderr.write(`  ${r.id} (${r.title})\n`);
    for (const [state, present] of Object.entries(r.states)) {
      if (!present) process.stderr.write(`    missing: ${state}\n`);
    }
    for (const f of r.missingFiles) process.stderr.write(`    missing file: ${f}\n`);
  }
  process.exit(1);
}

process.stdout.write(`Portal blueprint coverage PASSED — ${results.length} blueprint(s) green.\n`);
