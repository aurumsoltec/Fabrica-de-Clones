/**
 * FF-20 — "Logs never contain sensitive material."
 * fitness-functions.md FF-20 · observability.md §1 · P16.07
 *
 * "How: unit tests feeding tokens, prompts, document text and signed URLs
 *  through the logger and asserting redaction [packages/observability/test/
 *  redaction.test.ts, run by `pnpm test`]; ESLint bans `console.*` outside
 *  packages/observability [eslint.boundaries.mjs]; a test asserts no logger
 *  call site passes a raw request body."
 *
 * This file is the static half run by `pnpm fitness`: a `console.*` ban
 * re-check (belt-and-braces alongside the ESLint rule, matching every other
 * FF's pattern of a repo-wide static scan) and the raw-body grep.
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SOURCE_EXT = /\.(ts|tsx)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', '.next', 'coverage', '.git', 'build']);

function walk(dir, out = []) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else if (SOURCE_EXT.test(entry.name) && !entry.name.includes('.test.')) {
      out.push(full);
    }
  }
  return out;
}

const CONSOLE_CALL = /\bconsole\s*\.\s*(log|info|warn|error|debug|trace)\s*\(/;
// The bare body reference itself, not a derived sub-field (`req.body.provider`
// is a named, presumably-safe field; `req.body` alone is the whole payload).
const RAW_BODY_TO_LOGGER =
  /\.(info|warn|error|debug|trace|fatal)\s*\([^;]*\b(req|request)\.(raw)?[Bb]ody(?![.[\w])/;

/**
 * @param {string} rootDir
 * @returns {{ file: string, rule: string, message: string }[]}
 */
export function checkRedactionGuard(rootDir) {
  const violations = [];

  for (const srcDir of ['apps', 'packages']) {
    const base = join(rootDir, srcDir);
    if (!existsSync(base)) continue;
    for (const projectDir of readdirSync(base, { withFileTypes: true })) {
      if (!projectDir.isDirectory()) continue;
      const projectSrc = join(base, projectDir.name, 'src');
      // The redacting logger's own implementation is the sanctioned console sink.
      if (relative(rootDir, projectSrc) === join('packages', 'observability', 'src')) continue;

      for (const file of walk(projectSrc)) {
        const text = readFileSync(file, 'utf8');
        const relPath = relative(rootDir, file);

        if (CONSOLE_CALL.test(text)) {
          violations.push({ file: relPath, rule: 'no-console-outside-observability', message: `${relPath} calls console.* directly — use @vyra/observability's logger.` });
        }
        if (RAW_BODY_TO_LOGGER.test(text)) {
          violations.push({ file: relPath, rule: 'no-raw-body-to-logger', message: `${relPath} appears to pass a raw request/response body to a logger call — bodies are never logged wholesale (AC-3).` });
        }
      }
    }
  }

  return violations;
}
