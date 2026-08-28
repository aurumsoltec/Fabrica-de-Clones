#!/usr/bin/env node
/**
 * P15.20 AC-3 — "A manifest entry with no corresponding rendering rule is
 * reported, so a new guarded route cannot be silently unrepresented on its
 * surface."
 *
 * Cross-references PORTAL_IA/STUDIO_IA/CONTROL_IA (packages/ui/src/shell/
 * route-manifest.ts — the P3.07-consuming manifest apps/web renders from)
 * against the real `page.tsx` files FF-17's analyzeWebPages() finds. A
 * manifest entry whose path has no page.tsx is reported by name.
 *
 * Informational, not a CI gate: most of the current gap is not a rendering
 * defect but a genuine, disclosed apps/api backend absence (Studio queue/
 * tenant listing, Control commercial/provider/admin routes — see this
 * branch's P15 commit messages). Wiring this as a hard pass/fail would
 * conflate "the screen was never built" with "the screen cannot be built
 * yet", which are different debts with different owners. Run manually or
 * from a dashboard, not from `pnpm fitness`.
 */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { analyzeWebPages } from './lib/route-manifest.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// route-manifest.ts is TypeScript; a plain Node ESM import cannot load it
// directly without a build step. Re-derive the declared paths from source
// text instead — this script only needs the `path: '...'` literals, not
// the full typed module.
const manifestSrc = readFileSync(join(ROOT, 'packages/ui/src/shell/route-manifest.ts'), 'utf8');
const declaredPaths = [...manifestSrc.matchAll(/path:\s*'([^']+)'/g)].map((m) => m[1]);

const { routes: pageRoutes } = analyzeWebPages(ROOT);
const renderedPaths = new Set(
  pageRoutes.map((r) => {
    // apps/web/src/app/portal/dashboard/page.tsx -> /portal/dashboard
    const segments = r.file.replace('apps/web/src/app', '').replace(/\/page\.tsx?$/, '');
    return segments.replace(/\[([^\]]+)\]/g, ':$1') || '/';
  }),
);

const missing = declaredPaths.filter((p) => !renderedPaths.has(p));
const covered = declaredPaths.filter((p) => renderedPaths.has(p));

console.log(`manifest coverage: ${covered.length}/${declaredPaths.length} declared IA entries have a rendered page.tsx`);
if (missing.length > 0) {
  console.log("\nnot yet rendered (see this branch's P15 commit history for the backend reason):");
  for (const p of missing) console.log(`  - ${p}`);
}
