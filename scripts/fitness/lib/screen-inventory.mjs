/**
 * P24.07 AC-1 — the screen inventory, reconciled against §31/32/33's
 * blueprint lists in both directions (ASM-P24-03).
 *
 * Reuses the three surfaces' own blueprint registries rather than a fourth,
 * parallel list: `PORTAL_BLUEPRINTS` (files-array shape, portal-blueprint-
 * coverage.mjs), `STUDIO_BLUEPRINTS`/`CONTROL_BLUEPRINTS` (page+siblings
 * shape). Three redirect-only pages (`portal/page.tsx`, `studio/page.tsx`,
 * `control/page.tsx`) are not screens — each is a plain
 * `redirect(...)` to the surface's real first screen — and are the only
 * exempt real routes.
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PORTAL_BLUEPRINTS } from './portal-blueprint-coverage.mjs';
import { STUDIO_BLUEPRINTS } from './studio-blueprint-coverage.mjs';
import { CONTROL_BLUEPRINTS } from './control-blueprint-coverage.mjs';

// `page.tsx` (root) is a deliberate placeholder never actually reached —
// middleware.ts redirects every request away from it before it renders
// (its own doc comment). `api/health` is a health-check endpoint, not a
// screen. `portal|studio|control/page.tsx` are each a bare redirect to the
// surface's real first screen.
const REDIRECT_ONLY = new Set(['page.tsx', 'portal/page.tsx', 'studio/page.tsx', 'control/page.tsx']);

function findRoutePages(dir, base) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) { out.push(...findRoutePages(full, base)); continue; }
    if (entry.name === 'page.tsx') out.push(full.slice(base.length + 1));
  }
  return out;
}

/**
 * @returns {{ realRoutes: string[], declaredFiles: Set<string>, unreferencedRoutes: string[] }}
 */
export function reconcileScreenInventory(root) {
  const webApp = join(root, 'apps', 'web', 'src', 'app');
  const realRoutes = findRoutePages(webApp, webApp)
    .filter((rel) => !REDIRECT_ONLY.has(rel))
    .map((rel) => rel.split('/').join('/'));

  const declaredFiles = new Set();
  for (const bp of PORTAL_BLUEPRINTS) {
    for (const f of bp.files) declaredFiles.add(f.slice(f.indexOf('apps/web/src/app/') + 'apps/web/src/app/'.length));
  }
  for (const bp of [...STUDIO_BLUEPRINTS, ...CONTROL_BLUEPRINTS]) {
    declaredFiles.add(bp.page);
    for (const s of bp.siblings) declaredFiles.add(s);
  }

  const unreferencedRoutes = realRoutes.filter((r) => !declaredFiles.has(r));

  return { realRoutes, declaredFiles, unreferencedRoutes };
}

export function screenCount() {
  return { portal: PORTAL_BLUEPRINTS.length, studio: STUDIO_BLUEPRINTS.length, control: CONTROL_BLUEPRINTS.length };
}
