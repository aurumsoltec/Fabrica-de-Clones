#!/usr/bin/env node
/**
 * FF-12 — No mechanism bypasses provider voice verification.
 * fitness-functions.md FF-12 · prd.md §9.2, FR-ID06 · P5.08
 *
 * Usage: node scripts/fitness/ff-12-voice-verification.mjs [--root <dir>]
 */

import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync, existsSync } from 'node:fs';
import { analyzeVoiceVerification } from './lib/voice-verification.mjs';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const ROOT =
  rootFlag !== -1 && argv[rootFlag + 1]
    ? argv[rootFlag + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const git = (args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });

const tracked = (git(['ls-files']).stdout ?? '').split('\n').filter(Boolean);
const scoped = tracked.filter(
  (f) => (f.startsWith('apps/') || f.startsWith('packages/')) && /\.(ts|tsx)$/.test(f),
);

const files = [];
for (const rel of scoped) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) continue;
  files.push({ path: rel, content: readFileSync(abs, 'utf8') });
}

const { violations } = analyzeVoiceVerification(files);

console.log(`FF-12  filesScanned=${files.length}  violations=${violations.length}`);

if (violations.length === 0) {
  console.log('FF-12 PASS — no verification bypass found.');
  process.exit(0);
}

console.error('\nFF-12 FAIL — a voice verification bypass was found:\n');
for (const v of violations) console.error(`  - ${v.message}`);
console.error('');
process.exit(1);
