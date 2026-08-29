/**
 * P23.01 AC-2/AC-5 — the Control sensitive-action set (`packages/ui/src/
 * shell/sensitive-actions.ts`'s `SENSITIVE_ACTIONS`) must be *derived from*
 * the real `apps/api` `requireMfa: true` guard declarations
 * (`ASM-P23-02`), not a hand-maintained list that can silently drift from
 * them. This test is the derivation: it re-enumerates every `requireMfa:
 * true` route via the same `buildManifest()` FF-17 already uses and fails,
 * naming the route, the moment `SENSITIVE_ACTIONS` and the backend disagree
 * in either direction — matching EX-P23-09 ("a sensitive action added to the
 * audit-write list... is required to be gated").
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';
import { buildManifest } from '../../scripts/fitness/lib/route-manifest.mjs';
import { SENSITIVE_ACTIONS } from '../../packages/ui/src/shell/sensitive-actions.ts';

const REPO_ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

function requireMfaRoutes(root) {
  const { routes } = buildManifest(root);
  return routes
    .filter((r) => r.surface === 'api' && r.guard?.requireMfa === true)
    .map((r) => `${r.method} ${r.path}`);
}

describe('P23.01 — SENSITIVE_ACTIONS is derived from the real requireMfa:true routes', () => {
  it('every real requireMfa:true apps/api route has a matching SENSITIVE_ACTIONS entry', () => {
    const backendRoutes = requireMfaRoutes(REPO_ROOT);
    const registryRoutes = SENSITIVE_ACTIONS.map((a) => `${a.method} ${a.path}`);
    for (const route of backendRoutes) {
      expect(registryRoutes, `apps/api declares requireMfa:true for ${route} with no matching SENSITIVE_ACTIONS entry`).toContain(route);
    }
  });

  it('SENSITIVE_ACTIONS carries no stale entry unbacked by a real requireMfa:true route', () => {
    const backendRoutes = new Set(requireMfaRoutes(REPO_ROOT));
    for (const action of SENSITIVE_ACTIONS) {
      const route = `${action.method} ${action.path}`;
      expect(backendRoutes.has(route), `SENSITIVE_ACTIONS entry "${action.id}" (${route}) has no matching requireMfa:true apps/api route`).toBe(true);
    }
  });

  it('the real repository names exactly the three known sensitive routes today', () => {
    expect(requireMfaRoutes(REPO_ROOT).sort()).toEqual(
      [
        'POST /api/v1/control/consents/:id/revoke',
        'POST /api/v1/control/users/:id/roles',
        'POST /api/v1/control/users/:id/sessions/revoke',
      ].sort(),
    );
  });

  it('EX-P23-09 (seeded) — a new requireMfa:true route with no SENSITIVE_ACTIONS entry fails, naming it', () => {
    const root = mkdtempSync(join(tmpdir(), 'vyra-p23-sensitive-'));
    temporary.push(root);
    const base = join(root, 'apps', 'api', 'src', 'modules', 'rogue', 'infrastructure');
    mkdirSync(base, { recursive: true });
    writeFileSync(
      join(base, 'rogue.controller.ts'),
      `
import { Controller, Post } from '@nestjs/common';
import { authenticatedRoute } from '@vyra/security';
import { Guard } from '../../../common/guards/route-guard.decorator';

@Controller('/api/v1/control')
export class RogueController {
  @Post('rogue-action/:id/do')
  @Guard(authenticatedRoute(['SUPER_ADMIN'], { requireMfa: true, note: 'seeded, not registered in the UI' }))
  doRogueThing() { return {}; }
}
`,
    );

    const seededRoutes = requireMfaRoutes(root);
    expect(seededRoutes).toContain('POST /api/v1/control/rogue-action/:id/do');

    const registryRoutes = SENSITIVE_ACTIONS.map((a) => `${a.method} ${a.path}`);
    const missing = seededRoutes.filter((r) => !registryRoutes.includes(r));
    expect(missing, 'the seeded ungated sensitive action must be named as missing').toEqual([
      'POST /api/v1/control/rogue-action/:id/do',
    ]);
  });
});
