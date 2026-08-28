/**
 * FF-16 — "Dashboards never call providers synchronously."
 * fitness-functions.md FF-16 · performance.md §4 · P14.07
 *
 * "How: a dependency-cruiser rule forbidding modules/performance/**
 *  request handlers from importing PublishingProvider; plus a test
 *  asserting the performance endpoint makes zero provider calls against
 *  the mock. Fails when: an import or a call is observed."
 *
 * This is the static half, mirroring `lib/no-local-media.mjs` (FF-21) and
 * `lib/model-identifier-isolation.mjs` (FF-09): a pure grep over
 * `apps/api/src/modules/performance` for any import from `@vyra/providers`
 * (which is the only place `PublishingProvider` — or any other provider
 * port — can come from). The dynamic two-thirds (the zero-call assertion
 * against the mock) is `apps/api/test/performance/performance-read.
 * integration.test.ts`.
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SOURCE_EXT = /\.(ts|tsx|mts|cts|js|mjs|cjs|jsx)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', '.next', 'coverage', '.git', 'build']);
const DEFAULT_AREA = 'apps/api/src/modules/performance';

const PROVIDER_IMPORT = /from\s+['"]@vyra\/providers['"]/g;

const TEST_FIXTURE_MARKER = /FF-16:\s*test fixture/i;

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

function isExempted(text, matchIndex) {
  const windowStart = Math.max(0, matchIndex - 200);
  return TEST_FIXTURE_MARKER.test(text.slice(windowStart, matchIndex));
}

export function checkPerformanceNoProviderCall(root, area = DEFAULT_AREA) {
  const violations = [];
  for (const file of walk(join(root, area))) {
    const rel = relative(root, file).replace(/\\/g, '/');
    const text = readFileSync(file, 'utf8');

    for (const match of text.matchAll(PROVIDER_IMPORT)) {
      if (isExempted(text, match.index)) continue;
      const line = text.slice(0, match.index).split('\n').length;
      violations.push({
        rule: 'provider-import-in-performance-module',
        file: rel,
        line,
        message:
          `${rel}:${line} imports @vyra/providers from inside the performance module — FF-16/NFR-03 forbids ` +
          `modules/performance/** from ever reaching PublishingProvider; a dashboard open must never become a provider call.`,
      });
    }
  }
  return violations;
}
