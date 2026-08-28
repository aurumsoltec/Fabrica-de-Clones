/**
 * ADR-0035 — "These libraries are tools. None of them is the VYRA Design
 * System." Enforced by "the same dependency lint that enforces FF-04"
 * (ADR-0035 §Decision, point 1) — this is that lint's toolkit-specific half.
 *
 * epic-P19.md AE1: "A screen importing Recharts, TanStack Table, dnd-kit,
 * Tiptap or Motion directly fails the boundary lint naming the file."
 *
 * Pure analysis library, mirroring graph.mjs: it takes a repository root and
 * returns violations; it never exits or prints. `ff-04-dependency-graph.mjs`
 * folds this into the same FF-04 exit code, and
 * `test/architecture/toolkit-boundary.test.mjs` drives it against seeded
 * fixture trees so AE1 is proven to go red, not merely observed green.
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { extractImports } from './graph.mjs';

/**
 * The five ADR-0035 libraries and the packages/ui family that owns each.
 * Sub-path imports (e.g. `@dnd-kit/core/utilities`) are caught too, since the
 * boundary is the package, not one entry point of it.
 */
export const TOOLKIT_LIBRARIES = {
  recharts: 'chart primitives (P19.01/P19.02)',
  '@tanstack/react-table': 'data-grid primitives (P19.03/P19.04)',
  '@dnd-kit/core': 'drag-and-drop primitives (P19.08/P19.09)',
  '@dnd-kit/sortable': 'drag-and-drop primitives (P19.08/P19.09)',
  '@dnd-kit/utilities': 'drag-and-drop primitives (P19.08/P19.09)',
  '@tiptap/core': 'the script editor primitive (P19.07)',
  '@tiptap/react': 'the script editor primitive (P19.07)',
  '@tiptap/pm': 'the script editor primitive (P19.07)',
  '@tiptap/extension-document': 'the script editor primitive (P19.07)',
  '@tiptap/extension-text': 'the script editor primitive (P19.07)',
  motion: 'motion primitives (ADR-0035)',
};

/**
 * The only places these imports are legitimate: the wrapper source itself,
 * and `packages/ui`'s own test suite — a test is not shipped runtime code,
 * and white-box coverage of the wrapper (e.g. asserting what the schema does
 * to a raw ProseMirror parse) needs the library the wrapper is built on. The
 * same reasoning already scopes the `packages/contracts` zero-I/O rule to
 * `src/` only (`eslint.boundaries.mjs`).
 */
export const WRAPPED_AREAS = ['packages/ui/src/', 'packages/ui/test/'];

const SOURCE_EXT = /\.(ts|tsx|mts|cts|js|mjs|cjs|jsx)$/;

function walk(dir, out = []) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (SOURCE_EXT.test(entry.name)) out.push(full);
  }
  return out;
}

const normalise = (p) => p.split(sep).join('/');

function matchLibrary(spec) {
  return Object.keys(TOOLKIT_LIBRARIES).find((lib) => spec === lib || spec.startsWith(`${lib}/`));
}

/**
 * Scan `apps/**` and `packages/**` (default) for a direct import of one of
 * the five sanctioned libraries outside `packages/ui/src/`.
 */
export function analyzeToolkitBoundary(root, areas = ['apps', 'packages']) {
  const violations = [];

  for (const area of areas) {
    for (const file of walk(join(root, area))) {
      const rel = normalise(relative(root, file));
      if (WRAPPED_AREAS.some((area) => rel.startsWith(area))) continue;

      const specs = extractImports(readFileSync(file, 'utf8'));
      for (const spec of specs) {
        const match = matchLibrary(spec);
        if (!match) continue;
        violations.push({
          rule: 'toolkit-boundary',
          file: rel,
          import: spec,
          message:
            `${rel}: imports "${spec}" directly — ADR-0035 requires ${TOOLKIT_LIBRARIES[match]} ` +
            `to be consumed through a packages/ui primitive, never imported by a screen`,
        });
      }
    }
  }

  return violations;
}
