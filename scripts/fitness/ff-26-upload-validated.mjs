#!/usr/bin/env node
/**
 * FF-26 — Upload validation is applied on every upload route.
 * fitness-functions.md FF-26 · P9.07, P9.10
 *
 * Usage: node scripts/fitness/ff-26-upload-validated.mjs [--root <dir>]
 */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkUploadValidationStructure } from './lib/upload-validation-structure.mjs';

const argv = process.argv.slice(2);
const flag = argv.indexOf('--root');
const ROOT =
  flag !== -1 && argv[flag + 1]
    ? argv[flag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const KNOWLEDGE_SRC_DIR = join(ROOT, 'apps', 'worker-ai', 'src', 'knowledge');
const violations = checkUploadValidationStructure(KNOWLEDGE_SRC_DIR);

console.log(`FF-26  routes checked  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('FF-26 PASS — every upload route validates before it parses.');
  process.exit(0);
}

console.error('\nFF-26 FAIL — upload must be validated before parsing (fitness-functions.md FF-26):\n');
for (const item of violations) console.error(`  - ${item.message}`);
console.error('');
process.exit(1);
