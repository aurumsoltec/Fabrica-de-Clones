/**
 * FF-06 — "content_item.state is written only by modules/workflow."
 * fitness-functions.md FF-06 · workflows-state-machines.md §1 · I-CT1 · P8.11
 *
 * "How: static check that content_item.state is written only by
 *  modules/workflow; ESLint boundary rule plus a repository-level assertion
 *  that the state column has no setter outside the transition executor.
 *  Fails when: another module writes the column."
 *
 * Pure analysis library, mirroring `lib/ledger-authority.mjs` (FF-07): it
 * takes a directory and returns violations, never exits or prints. The CLI
 * entry point is `ff-06-content-item-write-authority.mjs`;
 * `test/architecture/ff-06.test.mjs` drives this same library against seeded
 * fixture trees so the check is proven to go red, not merely to go green.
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

/**
 * The one sanctioned writer — `applyTransition`, the transition engine's own
 * repository (`domain/ports.ts`'s `ContentItemRepository` implementation).
 * Path is repo-relative with forward slashes, matched as a suffix so this
 * check is agnostic to where the repository itself lives on disk.
 */
export const SANCTIONED_WRITER =
  'apps/api/src/modules/workflow/infrastructure/content-item-repository.ts';

/** A raw `UPDATE content_item ... SET ... state = ...` — SQL is free-form and multi-line, so this scans whole-file text, not per-line. */
const RAW_SQL_STATE_WRITE = /UPDATE\s+content_item\b[\s\S]{0,300}?\bSET\b[\s\S]{0,300}?\bstate\s*=/i;

/** A Drizzle-style `.update(contentItem)...set({ ... state ... })`. */
const DRIZZLE_STATE_WRITE = /\.update\(\s*contentItem\s*\)[\s\S]{0,300}?\.set\(\s*\{[\s\S]{0,300}?\bstate\s*[:=]/;

function isSanctioned(relPath) {
  return relPath.replace(/\\/g, '/').endsWith(SANCTIONED_WRITER);
}

/**
 * The FF-06 static check: no source file other than the sanctioned writer
 * may issue a raw SQL or Drizzle write to `content_item.state`.
 */
export function checkContentItemWriteAuthority(root, areas = ['apps', 'packages']) {
  const violations = [];
  for (const area of areas) {
    for (const file of walk(join(root, area))) {
      const rel = relative(root, file).replace(/\\/g, '/');
      if (isSanctioned(rel)) continue;

      const text = readFileSync(file, 'utf8');
      const rawMatch = RAW_SQL_STATE_WRITE.exec(text);
      if (rawMatch) {
        violations.push(violation(rel, text, rawMatch.index, 'raw-sql-content-item-state-write'));
        continue;
      }
      const drizzleMatch = DRIZZLE_STATE_WRITE.exec(text);
      if (drizzleMatch) {
        violations.push(violation(rel, text, drizzleMatch.index, 'drizzle-content-item-state-write'));
      }
    }
  }
  return violations;
}

function violation(rel, text, index, rule) {
  const line = text.slice(0, index).split('\n').length;
  return {
    rule,
    file: rel,
    line,
    message:
      `${rel}:${line} writes content_item.state outside ${SANCTIONED_WRITER} — I-CT1 requires ` +
      `every state change to go through the workflow engine's transition executor ` +
      `(workflows-state-machines.md §1). Route this write through WorkflowEngine.trigger(...) instead.`,
  };
}
