#!/usr/bin/env node
/**
 * Portal vocabulary lint — CI entry point (epic-P21 AC-4/AE3, `pnpm fitness`).
 */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanPortalVocabulary } from './lib/portal-vocabulary.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');

const violations = scanPortalVocabulary(ROOT);

if (violations.length > 0) {
  process.stderr.write('Portal vocabulary lint FAILED — machine vocabulary rendered in the Portal (PD-01):\n\n');
  for (const v of violations) {
    process.stderr.write(`  ${v.file}:${v.line}  "${v.term}"  -> ${JSON.stringify(v.text)}\n`);
  }
  process.exit(1);
}

process.stdout.write(`Portal vocabulary lint PASSED — 0 violations.\n`);
