/**
 * P23.04 AC-2 — the Control role/capability matrix
 * (`packages/ui/src/shell/sensitive-actions.ts`'s `ROLE_CAPABILITY_MATRIX`)
 * must be "sourced from the P3.06 role model rather than a duplicated UI
 * table": each capability names a real guarded route, and this test
 * re-derives that route's actual role list via `buildManifest()` (the same
 * FF-17 static analysis) and fails, naming the capability, on drift.
 */
import { describe, it, expect } from 'vitest';
import { buildManifest } from '../../scripts/fitness/lib/route-manifest.mjs';
import { ROLE_CAPABILITY_MATRIX } from '../../packages/ui/src/shell/sensitive-actions.ts';

const REPO_ROOT = process.cwd();

describe('ROLE_CAPABILITY_MATRIX is derived from the real apps/api guards', () => {
  const { routes } = buildManifest(REPO_ROOT);
  const byRoute = new Map(routes.filter((r) => r.surface === 'api').map((r) => [`${r.method} ${r.path}`, r]));

  it('every capability names a route that actually exists', () => {
    for (const entry of ROLE_CAPABILITY_MATRIX) {
      expect(byRoute.has(entry.route), `ROLE_CAPABILITY_MATRIX capability "${entry.capability}" names route ${entry.route}, not found in apps/api`).toBe(true);
    }
  });

  it('every capability\'s role list matches its route\'s real @Guard role list exactly', () => {
    for (const entry of ROLE_CAPABILITY_MATRIX) {
      const route = byRoute.get(entry.route);
      const realRoles = new Set(route?.guard?.roles ?? []);
      const matrixRoles = new Set(entry.roles);
      expect(
        [...matrixRoles].sort(),
        `capability "${entry.capability}" (${entry.route}): matrix says [${entry.roles.join(', ')}], apps/api guard says [${[...realRoles].join(', ')}]`,
      ).toEqual([...realRoles].sort());
    }
  });
});
