/**
 * FF-25 — "SSRF controls are applied on every outbound fetch path, not only
 * the first one written."
 * fitness-functions.md FF-25 · P9.06, P9.10
 *
 * A raw network call (`http(s).request`, global `fetch`, or a common HTTP
 * client) outside the guard's own implementation is, by construction, an
 * outbound path FF-25 has not checked — knowledge ingestion's link fetch is
 * required to go through `guardedFetch`/`resolveForEgress`
 * (`apps/worker-ai/src/knowledge/security/egress-guard.ts`), the one place
 * permitted to open a raw connection.
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const SOURCE = /\.(tsx?|mts|cts|jsx?|mjs|cjs)$/;
const SKIP = new Set(['node_modules', 'dist', '.next', 'coverage', '.git']);

/** The only file permitted to open a raw outbound connection. */
export const EGRESS_GUARD_PATH = 'apps/worker-ai/src/knowledge/security/egress-guard.ts';

const RAW_FETCH_PATTERNS = [
  { pattern: /\bhttps?\.request\s*\(/, name: 'http(s).request' },
  { pattern: /\bhttps?\.get\s*\(/, name: 'http(s).get' },
  { pattern: /(^|[^.\w])fetch\s*\(/, name: 'global fetch' },
  { pattern: /\baxios[.(]/, name: 'axios' },
  { pattern: /\bgot\s*\(/, name: 'got' },
  { pattern: /require\(\s*['"]node-fetch['"]\s*\)|from\s+['"]node-fetch['"]/, name: 'node-fetch' },
  { pattern: /\bundici\b/, name: 'undici' },
];

function walk(dir, out = []) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (SOURCE.test(entry.name)) out.push(full);
  }
  return out;
}

const normalise = (p) => p.split(sep).join('/');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

/**
 * @returns {{rule:string,file:string,line:number,value:string,message:string}[]}
 */
export function analyzeEgressIsolation(root, areas = ['apps/worker-ai/src']) {
  const violations = [];

  for (const area of areas) {
    for (const file of walk(join(root, area))) {
      const rel = normalise(relative(root, file));
      if (rel === EGRESS_GUARD_PATH) continue;
      if (rel.endsWith('.test.ts') || rel.endsWith('.test.mjs')) continue;

      const code = stripComments(readFileSync(file, 'utf8'));
      const lines = code.split('\n');

      lines.forEach((line, index) => {
        for (const { pattern, name } of RAW_FETCH_PATTERNS) {
          if (pattern.test(line)) {
            violations.push({
              rule: 'raw-fetch-outside-egress-guard',
              file: rel,
              line: index + 1,
              value: name,
              message: `${rel}:${index + 1} calls ${name} directly — outbound fetches must go through ${EGRESS_GUARD_PATH} (fitness-functions.md FF-25)`,
            });
          }
        }
      });
    }
  }

  return violations;
}
