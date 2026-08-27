/**
 * FF-05 — "Vector retrieval filters tenancy in SQL."
 * fitness-functions.md FF-05 · P9.05, P9.10
 *
 * "A static check that every query containing `<=>` also contains
 *  `tenant_id`. Fails when the static check finds a `<=>` query without
 *  `tenant_id`."
 *
 * Pure analysis so the rule can be driven against seeded fixture trees; the
 * entry point is `ff-05-vector-tenancy.mjs`, mirroring FF-22's own split
 * between `lib/sql-safety.mjs` and its CLI wrapper.
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const SOURCE = /\.(ts|tsx|mts|cts|js|mjs|cjs)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', '.next', 'coverage', '.git']);

function walk(dir, out = []) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (SOURCE.test(entry.name)) out.push(full);
  }
  return out;
}

const normalise = (p) => p.split(sep).join('/');

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/**
 * Find every SQL-shaped template literal or string containing a `<=>`
 * (pgvector's distance operator) and check it also names `tenant_id`.
 *
 * A template literal is scanned as a whole (not line by line) because a real
 * query normally spans several lines — checking one line at a time would miss
 * a `tenant_id` predicate written on a different line than the `<=>` operator.
 */
export function analyzeVectorTenancy(root, areas = ['apps', 'packages']) {
  const violations = [];

  for (const area of areas) {
    for (const file of walk(join(root, area))) {
      const rel = normalise(relative(root, file));
      const source = stripComments(readFileSync(file, 'utf8'));

      // Every backtick-delimited template literal in the file.
      const templates = source.match(/`[^`]*`/gs) ?? [];
      for (const template of templates) {
        if (!template.includes('<=>')) continue;
        if (template.includes('tenant_id')) continue;

        const index = source.indexOf(template);
        const lineNo = source.slice(0, index).split('\n').length;
        violations.push({
          rule: 'vector-query-missing-tenant-filter',
          file: rel,
          line: lineNo,
          message: `${rel}:${lineNo} runs a pgvector "<=>" query with no "tenant_id" predicate in the same statement (fitness-functions.md FF-05)`,
        });
      }
    }
  }

  return violations;
}
