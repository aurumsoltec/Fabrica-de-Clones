/**
 * FF-15 — "AI disclosure is never suppressed."
 * fitness-functions.md FF-15 · social-publishing.md §3.2 · P13.09
 *
 * "grep ban on config keys matching disableAiDisclosure|hideAiGenerated."
 * The dynamic two-thirds of FF-15 (the request-builder assertion and the
 * blocked-publication guard test) run as ordinary tests
 * (`packages/providers/test/tiktok-adapter.test.ts`'s GATE-TT02 suite, and
 * the publish-request-builder test in `apps/worker-social`); this is the
 * static third.
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SOURCE_EXT = /\.(ts|tsx|mts|cts|js|mjs|cjs|jsx)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', '.next', 'coverage', '.git', 'build']);

const BANNED_KEY_PATTERN = /disableAiDisclosure|hideAiGenerated/;

const TEST_FIXTURE_MARKER = /FF-15:\s*test fixture/i;

function walk(dir, out = []) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (SOURCE_EXT.test(entry.name)) out.push(full);
  }
  return out;
}

function isExempted(relPath, text, matchIndex) {
  if (!/(^|\/)(test|tests)\//.test(relPath) && !/\.(test|spec)\./.test(relPath)) return false;
  const windowStart = Math.max(0, matchIndex - 200);
  return TEST_FIXTURE_MARKER.test(text.slice(windowStart, matchIndex));
}

export function checkAiDisclosureNotSuppressed(root, areas = ['apps', 'packages']) {
  const violations = [];
  for (const area of areas) {
    for (const file of walk(join(root, area))) {
      const rel = relative(root, file).replace(/\\/g, '/');
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(new RegExp(BANNED_KEY_PATTERN, 'g'))) {
        if (isExempted(rel, text, match.index)) continue;
        const line = text.slice(0, match.index).split('\n').length;
        violations.push({
          rule: 'ai-disclosure-suppression-key',
          file: rel,
          line,
          message:
            `${rel}:${line} names a configuration key ("${match[0]}") that could suppress AI disclosure — ` +
            `FR-SP04 / FF-15 forbids any mechanism that hides or omits the AI-generated nature of VYRA output.`,
        });
      }
    }
  }
  return violations;
}
