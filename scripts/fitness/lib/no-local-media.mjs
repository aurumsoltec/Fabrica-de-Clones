/**
 * FF-21 — "No media persists on the local filesystem."
 * fitness-functions.md FF-21 · NFR-11 · P11.09
 *
 * "How: ESLint no-restricted-imports on node:fs write APIs within
 *  modules/media and the media workers, allowing only a streaming temp path
 *  helper; plus an integration test that runs a full ingest and asserts the
 *  configured temp directory is empty afterwards. Fails when: a disallowed
 *  fs write is found or temp files remain."
 *
 * This is the static half, mirroring `lib/content-item-write-authority.mjs`
 * (FF-06) and `lib/model-identifier-isolation.mjs` (FF-09): a pure grep over
 * `apps/worker-media/src/media` for a disk-write API. No sanctioned
 * streaming-temp-path helper exists in this codebase — the ingestion
 * pipeline (`checksum-stream.ts`) pipes bytes in memory only, so there is no
 * exception to carve out.
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SOURCE_EXT = /\.(ts|tsx|mts|cts|js|mjs|cjs|jsx)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', '.next', 'coverage', '.git', 'build']);
const DEFAULT_AREA = 'apps/worker-media/src/media';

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

/** A disk-write API from `node:fs`/`fs`, called or imported. */
const FS_WRITE_CALL = /\b(writeFileSync|writeFile|createWriteStream|appendFile|appendFileSync|mkdtempSync|mkdtemp)\s*\(/g;
const FS_MODULE_IMPORT = /from\s+['"](node:)?fs(\/promises)?['"]/g;

const TEST_FIXTURE_MARKER = /FF-21:\s*test fixture/i;

function isExempted(text, matchIndex) {
  const windowStart = Math.max(0, matchIndex - 200);
  return TEST_FIXTURE_MARKER.test(text.slice(windowStart, matchIndex));
}

export function checkNoLocalMedia(root, areas = [DEFAULT_AREA]) {
  const violations = [];
  for (const area of areas) {
    for (const file of walk(join(root, area))) {
      const rel = relative(root, file).replace(/\\/g, '/');
      const text = readFileSync(file, 'utf8');

      for (const match of text.matchAll(FS_MODULE_IMPORT)) {
        if (isExempted(text, match.index)) continue;
        const line = text.slice(0, match.index).split('\n').length;
        violations.push({
          rule: 'fs-module-imported',
          file: rel,
          line,
          message: `${rel}:${line} imports node:fs in the media pipeline — FF-21/NFR-11 forbids any local disk write path here; stream in memory instead.`,
        });
      }
      for (const match of text.matchAll(FS_WRITE_CALL)) {
        if (isExempted(text, match.index)) continue;
        const line = text.slice(0, match.index).split('\n').length;
        violations.push({
          rule: 'fs-write-call',
          file: rel,
          line,
          message: `${rel}:${line} calls a local-disk write API ("${match[1]}") in the media pipeline — FF-21/NFR-11 forbids it.`,
        });
      }
    }
  }
  return violations;
}
