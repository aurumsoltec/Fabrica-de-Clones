/**
 * P15.20 — "roles/manifest/layouts cannot maintain three divergent sources."
 * `packages/ui/src/shell/route-manifest.ts`'s `PORTAL_IA`/`STUDIO_IA`/
 * `CONTROL_IA` and their `PORTAL_ROLES`/`STUDIO_ROLES`/`CONTROL_ROLES` are
 * the one canonical source. `portal/layout.tsx`, `studio/layout.tsx` and
 * `control/layout.tsx` import those constants directly (true derivation,
 * checked by `tsc`, nothing to test here). Two copies cannot be a direct
 * import for a structural reason each is documented against:
 *
 *  - `middleware.ts`'s `SURFACE_ROLES` — Edge runtime, `@vyra/ui`'s barrel
 *    is untested there.
 *  - every `page.tsx`'s own `export const routeGuard` — FF-17's analyzer
 *    (`scripts/fitness/lib/route-manifest.mjs`) parses source text; it
 *    cannot resolve an imported identifier, only a literal array.
 *
 * This suite is what turns those two into "pinned, checked copies" rather
 * than "silently divergent ones": a hand-edit to either that stops matching
 * the canonical manifest fails here.
 */
import { describe, it, expect, vi } from 'vitest';
import { join } from 'node:path';
import { PORTAL_IA, STUDIO_IA, CONTROL_IA, PORTAL_ROLES, STUDIO_ROLES, CONTROL_ROLES } from '@vyra/ui';
import { analyzeWebPages } from '../../../scripts/fitness/lib/route-manifest.mjs';

// `server-only` throws by design outside Next's own bundler resolution —
// same documented workaround `middleware-authorization-matrix.test.ts` uses,
// needed here because importing `../src/middleware` pulls in `./lib/session`.
vi.mock('server-only', () => ({}));

const { SURFACE_ROLES } = await import('../src/middleware');

const REPO_ROOT = join(__dirname, '..', '..', '..');

describe('P15.20 — middleware.SURFACE_ROLES matches the canonical per-surface role constants', () => {
  it('portal', () => expect(new Set(SURFACE_ROLES.portal)).toEqual(new Set(PORTAL_ROLES)));
  it('studio', () => expect(new Set(SURFACE_ROLES.studio)).toEqual(new Set(STUDIO_ROLES)));
  it('control', () => expect(new Set(SURFACE_ROLES.control)).toEqual(new Set(CONTROL_ROLES)));
});

interface ManifestEntry {
  readonly id: string;
  readonly path: string;
  readonly roles?: readonly string[];
}

interface WebPageRoute {
  file: string;
  guard: { access: string; roles: string[] | null } | null;
}

/** `/studio/clients/:id` -> `apps/web/src/app/studio/clients/[id]/page.tsx` (Next's dynamic-segment convention). */
function manifestPathToPageFile(path: string): string {
  const segments = path
    .split('/')
    .filter(Boolean)
    .map((s) => (s.startsWith(':') ? `[${s.slice(1)}]` : s));
  return join('apps', 'web', 'src', 'app', ...segments, 'page.tsx');
}

describe('P15.20 — every rendered page.tsx routeGuard.roles matches its canonical manifest entry', () => {
  const { routes } = analyzeWebPages(REPO_ROOT) as { routes: WebPageRoute[] };
  const byFile = new Map(routes.map((r) => [r.file, r]));

  const allEntries: ManifestEntry[] = [...PORTAL_IA, ...STUDIO_IA, ...CONTROL_IA];

  for (const entry of allEntries) {
    it(`${entry.id} (${entry.path})`, () => {
      const file = manifestPathToPageFile(entry.path);
      const route = byFile.get(file);
      expect(route, `no page.tsx found for manifest entry "${entry.id}" at expected path ${file}`).toBeDefined();
      expect(route!.guard, `${file} declares no routeGuard`).not.toBeNull();
      expect(new Set(route!.guard!.roles ?? []), `${file}'s routeGuard.roles does not match the manifest entry`).toEqual(
        new Set(entry.roles ?? []),
      );
    });
  }
});
