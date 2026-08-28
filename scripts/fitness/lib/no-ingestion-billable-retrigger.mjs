/**
 * FF-32 — "An ingestion failure never causes a billable re-render."
 * fitness-functions.md FF-32 · ADR-0034, guard G-5 · P11.10
 *
 * "(c) static check: no code path under the ingestion/reconciliation modules
 *  constructs a GenerationAttempt or calls VideoProvider.submit... Fails
 *  when: a second submission or attempt appears, or the commit is
 *  released/reversed."
 *
 * Scoped to the ingestion/reconciliation surface (`apps/worker-media/src/
 * media/video-ingestion.ts`, `render-reconciler.ts`, and any sibling file in
 * the same directory named `*ingest*`/`*reconcil*`): none of them may call
 * `VideoProvider.submit(...)`, insert a new `generation_attempt` row, or
 * call `releaseUsage(...)` — a commit is final (ADR-0034) and has no
 * compensation path, so a release call anywhere in this surface would be
 * exactly the "reversed" case FF-32 forbids.
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SOURCE_EXT = /\.(ts|tsx|mts|cts|js|mjs|cjs|jsx)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', '.next', 'coverage', '.git', 'build']);
const DEFAULT_AREA = 'apps/worker-media/src/media';

/** The ingestion/reconciliation surface — every file in this scope is checked, not only a named few. */
const INGESTION_RECONCILIATION_FILE = /(ingest|reconcil)/i;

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

const BANNED = [
  { pattern: /\.submit\s*\(/g, rule: 'render-submit-in-ingestion-path', label: 'calls .submit(' },
  {
    pattern: /INSERT\s+INTO\s+generation_attempt\b|insertGenerationAttempt\s*\(/gi,
    rule: 'new-generation-attempt-in-ingestion-path',
    label: 'constructs a new generation_attempt',
  },
  { pattern: /\breleaseUsage\s*\(/g, rule: 'usage-release-in-ingestion-path', label: 'calls releaseUsage(' },
];

const TEST_FIXTURE_MARKER = /FF-32:\s*test fixture/i;

function isExempted(text, matchIndex) {
  const windowStart = Math.max(0, matchIndex - 200);
  return TEST_FIXTURE_MARKER.test(text.slice(windowStart, matchIndex));
}

export function checkNoIngestionBillableRetrigger(root, areas = [DEFAULT_AREA]) {
  const violations = [];
  for (const area of areas) {
    for (const file of walk(join(root, area))) {
      const rel = relative(root, file).replace(/\\/g, '/');
      if (!INGESTION_RECONCILIATION_FILE.test(rel)) continue;

      const text = readFileSync(file, 'utf8');
      for (const { pattern, rule, label } of BANNED) {
        for (const match of text.matchAll(pattern)) {
          if (isExempted(text, match.index)) continue;
          const line = text.slice(0, match.index).split('\n').length;
          violations.push({
            rule,
            file: rel,
            line,
            message:
              `${rel}:${line} ${label} inside the ingestion/reconciliation surface — ADR-0034/G-5 (FF-32) ` +
              `forbids an ingestion failure ever triggering a second billable render or reversing a commit.`,
          });
        }
      }
    }
  }
  return violations;
}
