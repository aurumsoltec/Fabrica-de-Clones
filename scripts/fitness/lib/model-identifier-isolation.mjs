/**
 * FF-09 — "No model identifier appears outside configuration."
 * fitness-functions.md FF-09 · intelligence-engine.md §3, ADR-0015 · P10.08
 *
 * "How: grep -rEn "(gpt|deepseek|claude|gemini)[-_][a-z0-9.]+" apps packages
 *  --include=*.ts excluding packages/config and fixtures returns nothing.
 *  Fails when: any match."
 *
 * Pure analysis library, mirroring `lib/content-item-write-authority.mjs`
 * (FF-06): takes a directory and returns violations, never exits or prints.
 * The CLI entry point is `ff-09-model-identifier-isolation.mjs`;
 * `test/architecture/ff-09.test.mjs` drives this library against seeded
 * fixture trees so the check is proven to go red, not merely to go green.
 *
 * The pattern is deliberately case-sensitive (as the documented `grep -E`
 * command is, with no `-i`): a real model id is always lowercase-kebab
 * ('gpt-4o', 'deepseek-chat', 'claude-3-opus', 'gemini-1.5-pro'), while a
 * credential *key name* like `DEEPSEEK_API_KEY` (`packages/providers/src/
 * mode.ts`, P4.06 canon) is SCREAMING_SNAKE and never matches — that
 * distinction is exactly what keeps this check scoped to identifiers, not to
 * every mention of a vendor name.
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SOURCE_EXT = /\.(ts|tsx|mts|cts|js|mjs|cjs|jsx)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', '.next', 'coverage', '.git', 'build']);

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

/** The one sanctioned location — `packages/config` (FF-09's own exclusion). */
const SANCTIONED_DIR = 'packages/config/';

/** A vendor-model-shaped identifier, lowercase-kebab, case-sensitive. */
const MODEL_IDENTIFIER = /\b(gpt|deepseek|claude|gemini)[-_][a-z0-9.]+/g;

function isSanctioned(relPath) {
  const normalised = relPath.replace(/\\/g, '/');
  return normalised.startsWith(SANCTIONED_DIR);
}

export function checkModelIdentifierIsolation(root, areas = ['apps', 'packages']) {
  const violations = [];
  for (const area of areas) {
    for (const file of walk(join(root, area))) {
      const rel = relative(root, file).replace(/\\/g, '/');
      if (isSanctioned(rel)) continue;

      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(MODEL_IDENTIFIER)) {
        const line = text.slice(0, match.index).split('\n').length;
        violations.push({
          rule: 'model-identifier-outside-configuration',
          file: rel,
          line,
          identifier: match[0],
          message:
            `${rel}:${line} names a model identifier ("${match[0]}") outside ${SANCTIONED_DIR} — ` +
            `FR-IN04 requires model ids to live only in configuration (ADR-0015); route this ` +
            `through an opaque modelRef resolved by the router instead.`,
        });
      }
    }
  }
  return violations;
}
