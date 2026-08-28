/**
 * FF-27 — "Prompt injection is contained" (static half).
 * fitness-functions.md FF-27 · intelligence-engine.md §4.1 · P10.09
 *
 * The static half: no `IntelligenceProvider.complete(...)` call site in the
 * intelligence engine's own production source may construct its
 * `instructions` argument itself — every call must forward the sanctioned
 * builder's own output (`assembled.instructions` / `context.instructions`),
 * never a fresh string/template literal or a raw `templateBody`. This is
 * what P10.09 AC-1 ("FF-27 fails when prompt assembly occurs outside the
 * P10.01 builder") and AC-4 ("a new task added without going through the
 * builder fails the check") ask for — mirrors
 * `lib/content-item-write-authority.mjs` (FF-06)'s "one sanctioned writer"
 * shape, scoped to `.complete(...)` call sites rather than to every mention
 * of the word `instructions` (which also names an unrelated interface field
 * and the `ModelRequest` schema itself in `packages/contracts`).
 *
 * Scoped to `apps/worker-ai/src/intelligence` — the only place in this
 * codebase real client content is assembled into a prompt (`apps/worker-ai/
 * src/knowledge` never calls `.complete`, only `.embed`). Test files are out
 * of scope for the *static* half by design: `packages/providers/test/
 * adapter-harness.test.ts` (P4) calls `.complete()` directly with a trivial
 * literal to exercise the mock port itself, never real client content — the
 * dynamic half (`test/security/ff-27.test.mjs`) is what proves real
 * client/retrieved content stays out of the instruction region.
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

/** The one sanctioned call site: the router, which only ever forwards `assembleContext`'s own output (never a literal). */
export const SANCTIONED_WRITERS = ['apps/worker-ai/src/intelligence/model-router.ts'];

const DEFAULT_AREA = 'apps/worker-ai/src/intelligence';

function isSanctioned(relPath) {
  const normalised = relPath.replace(/\\/g, '/');
  return SANCTIONED_WRITERS.some((writer) => normalised.endsWith(writer));
}

const TEST_FIXTURE_MARKER = /FF-27:\s*test fixture/i;

function isExempted(text, matchIndex) {
  const windowStart = Math.max(0, matchIndex - 200);
  return TEST_FIXTURE_MARKER.test(text.slice(windowStart, matchIndex));
}

/**
 * A `.complete(` call whose argument object constructs `instructions` from
 * something other than the builder's own output, within the same call's
 * argument list (bounded window — call sites in this codebase are short).
 */
const COMPLETE_CALL = /\.complete\(\s*\{/g;
const SANCTIONED_SOURCE = /instructions\s*:\s*(assembled|context|assembledContext)\./;
const INSTRUCTIONS_KEY = /instructions\s*:/;
const CALL_WINDOW = 600;

export function checkPromptInjectionContainment(root, areas = [DEFAULT_AREA]) {
  const violations = [];
  for (const area of areas) {
    for (const file of walk(join(root, area))) {
      const rel = relative(root, file).replace(/\\/g, '/');
      if (isSanctioned(rel)) continue;

      const text = readFileSync(file, 'utf8');
      for (const call of text.matchAll(COMPLETE_CALL)) {
        const window = text.slice(call.index, call.index + CALL_WINDOW);
        const keyMatch = INSTRUCTIONS_KEY.exec(window);
        if (!keyMatch) continue; // this .complete( call doesn't set `instructions` at all here.
        if (SANCTIONED_SOURCE.test(window)) continue; // forwards the builder's own output — fine.

        const absoluteIndex = call.index + keyMatch.index;
        if (isExempted(text, absoluteIndex)) continue;
        const line = text.slice(0, absoluteIndex).split('\n').length;
        violations.push({
          rule: 'prompt-assembly-outside-context-builder',
          file: rel,
          line,
          message:
            `${rel}:${line} calls IntelligenceProvider.complete(...) with an "instructions" value ` +
            `not sourced from assembleContext()'s own output — intelligence-engine.md §4.1 requires ` +
            `every prompt to be assembled through the P10.01 builder; forward its result instead.`,
        });
      }
    }
  }
  return violations;
}
