/**
 * FF-22 — "No string-built SQL."
 * fitness-functions.md FF-22 · P2.09
 *
 * "Verifies: all SQL is parameterised. Fails when: an interpolated query is
 *  found outside the allowlist."
 *
 * Pure analysis so the rule can be driven against seeded fixture trees; the
 * entry point is `ff-22-no-string-built-sql.mjs`.
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * Execution sinks. A template literal reaching any of these carries SQL to the
 * server, so interpolation into it is injection.
 */
export const SQL_SINKS = [
  'db.execute',
  'database.execute',
  'client.query',
  'pool.query',
  'tx.execute',
  'trx.execute',
  'sql.raw',
  'sql.unsafe',
];

/**
 * The **only** sanctioned raw-SQL escape hatch (AC-3).
 *
 * fitness-functions.md FF-22: "`sql.raw` is allowlisted only in
 * `packages/database/migrations`." Migrations are plain reviewed SQL applied by
 * `vyra_migrator`, never built from user input.
 *
 * Every entry here is a hole in the check, so the list is data with a reason
 * attached and a test asserts it cannot grow silently.
 */
export const RAW_SQL_ALLOWLIST = [
  {
    path: 'packages/database/migrations',
    reason:
      'fitness-functions.md FF-22 — migrations are plain reviewed SQL applied by vyra_migrator, never built from request input.',
  },
];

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

export const isAllowlisted = (relativePath) =>
  RAW_SQL_ALLOWLIST.some((entry) => normalise(relativePath).startsWith(entry.path));

/** Strip comments so a commented-out example is not reported. */
function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/**
 * Does this template literal interpolate anything?
 *
 * Drizzle's `sql` tagged template is *safe* — it parameterises its
 * interpolations — so `sql\`... ${value}\`` is not a finding. The danger is a
 * template literal built by hand and then handed to an execution sink.
 */
const INTERPOLATED_TEMPLATE = /`[^`]*\$\{[^`]*`/;

/**
 * Analyse one repository root.
 * @returns {{rule:string,file:string,line:number,sink?:string,message:string}[]}
 */
export function analyzeSqlSafety(root, areas = ['apps', 'packages', 'scripts']) {
  const violations = [];

  for (const area of areas) {
    for (const file of walk(join(root, area))) {
      const rel = normalise(relative(root, file));
      if (isAllowlisted(rel)) continue;

      const source = stripComments(readFileSync(file, 'utf8'));
      const lines = source.split('\n');

      lines.forEach((line, index) => {
        const lineNo = index + 1;

        // AC-1 — an interpolated template literal handed to an execution sink.
        for (const sink of SQL_SINKS) {
          const escaped = sink.replace('.', '\\.');
          const call = new RegExp(`${escaped}\\s*\\(\\s*\`[^\`]*\\$\\{`);
          if (call.test(line)) {
            violations.push({
              rule: 'interpolated-sql',
              file: rel,
              line: lineNo,
              sink,
              message: `${rel}:${lineNo} interpolates a template literal into ${sink}() — parameterise it`,
            });
          }
        }

        // sql.raw outside the allowlist is a finding regardless of interpolation.
        if (/\bsql\.(raw|unsafe)\s*\(/.test(line)) {
          violations.push({
            rule: 'raw-sql-outside-allowlist',
            file: rel,
            line: lineNo,
            message: `${rel}:${lineNo} uses sql.raw/sql.unsafe outside ${RAW_SQL_ALLOWLIST[0].path}`,
          });
        }

        // A SQL-shaped string assembled with + concatenation.
        if (
          /['"`]\s*(SELECT|INSERT|UPDATE|DELETE|WHERE|FROM|VALUES)\b/i.test(line) &&
          /['"]\s*\+|\+\s*['"]/.test(line)
        ) {
          violations.push({
            rule: 'concatenated-sql',
            file: rel,
            line: lineNo,
            message: `${rel}:${lineNo} builds SQL by string concatenation — parameterise it`,
          });
        }
      });

      // A multi-line interpolated template passed to a sink.
      for (const sink of SQL_SINKS) {
        const escaped = sink.replace('.', '\\.');
        const multiline = new RegExp(`${escaped}\\s*\\(\\s*(\`[\\s\\S]*?\`)`, 'g');
        let match;
        while ((match = multiline.exec(source)) !== null) {
          if (!INTERPOLATED_TEMPLATE.test(match[1])) continue;
          const lineNo = source.slice(0, match.index).split('\n').length;
          const already = violations.some((v) => v.file === rel && v.line === lineNo);
          if (already) continue;
          violations.push({
            rule: 'interpolated-sql',
            file: rel,
            line: lineNo,
            sink,
            message: `${rel}:${lineNo} interpolates a multi-line template literal into ${sink}() — parameterise it`,
          });
        }
      }
    }
  }

  return violations;
}
