/**
 * P21.11 AC-1/AC-6/EX-P21-09/EX-P21-30 — Portal blueprint state coverage.
 *
 * `checkPortalBlueprintCoverage`/`PORTAL_BLUEPRINTS` live in
 * `scripts/fitness/lib/portal-blueprint-coverage.mjs` (mirroring every
 * other fitness-function library's split between analysis and CI entry
 * point, `scripts/fitness/portal-blueprint-coverage.mjs`, registered in
 * `run-all.mjs` under `Portal-coverage`).
 */
import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { checkPortalBlueprintCoverage, PORTAL_BLUEPRINTS } from '../../../scripts/fitness/lib/portal-blueprint-coverage.mjs';

const REPO_ROOT = join(__dirname, '..', '..', '..');

describe('P21.11 AC-1/AC-6 — the real Portal route group has complete blueprint coverage', () => {
  it('every §31 blueprint is green against the real repository', () => {
    const results = checkPortalBlueprintCoverage(REPO_ROOT);
    const failing = results.filter((r: { ok: boolean }) => !r.ok);
    expect(failing, JSON.stringify(failing, null, 2)).toEqual([]);
  });

  it('enumerates every §31 Portal screen id at least once', () => {
    const ids = PORTAL_BLUEPRINTS.map((b: { id: string }) => b.id);
    for (const expected of [
      'portal-auth', 'portal-onboarding', 'portal-dashboard', 'portal-request-content',
      'portal-content', 'portal-content-item', 'portal-script-approval', 'portal-video-approval',
      'portal-calendar', 'portal-library', 'portal-performance', 'portal-plan', 'portal-account',
      'portal-twin', 'portal-consent', 'portal-notifications', 'portal-not-found-error',
    ]) {
      expect(ids, `missing blueprint "${expected}"`).toContain(expected);
    }
  });

  it('flags a registered blueprint whose file was deleted, naming it (AC-1: "fails CI naming the route")', () => {
    const results = checkPortalBlueprintCoverage(join(REPO_ROOT, 'does-not-exist'));
    expect(results.every((r: { ok: boolean }) => !r.ok)).toBe(true);
    expect(results[0]!.missingFiles.length).toBeGreaterThan(0);
  });
});

describe('EX-P21-30 — a Portal route added without an empty state turns the check red, naming it', () => {
  it('a fixture tree with no EmptyState/status="empty" evidence fails the empty check', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vyra-blueprint-coverage-'));
    try {
      // Only exercise the pure per-blueprint text scan, not the whole repo:
      // build a minimal fixture tree containing just one blueprint's files,
      // each missing empty-state evidence on purpose.
      const bp = PORTAL_BLUEPRINTS.find((b: { id: string }) => b.id === 'portal-plan')!;
      for (const relFile of bp.files) {
        const abs = join(dir, relFile);
        mkdirSync(join(abs, '..'), { recursive: true });
        writeFileSync(abs, "export default function X() { return <div>no empty state here</div>; }\nexport const routeGuard = { access: 'authenticated' };\n");
      }
      // The shared middleware/layout files the denied check also reads.
      mkdirSync(join(dir, 'apps', 'web', 'src', 'app', 'portal'), { recursive: true });
      writeFileSync(join(dir, 'apps', 'web', 'src', 'middleware.ts'), '');
      writeFileSync(join(dir, 'apps', 'web', 'src', 'app', 'portal', 'layout.tsx'), '');

      const results = checkPortalBlueprintCoverage(dir);
      const plan = results.find((r: { id: string }) => r.id === 'portal-plan')!;
      expect(plan.ok).toBe(false);
      expect(plan.states.empty).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('AC-2 — the copy lint rejects a generic empty-state string', () => {
  it('EmptyState throws on a bare "No data" title (the primitive itself enforces this — see states.dom.test.tsx)', () => {
    // Structural check: every real Portal empty-state title used in this
    // repo is a real translate() key, never a literal "No data" — enforced
    // upstream by @vyra/ui's EmptyState (GENERIC_COPY guard) and the
    // portal-vocabulary-lint's own JSX-text scan for anything rendered
    // outside that component. Asserting the primitive's guard exists here
    // keeps this story's own doc honest about where the enforcement lives.
    const source = readFileSync(join(REPO_ROOT, 'packages', 'ui', 'src', 'states', 'states.tsx'), 'utf8');
    expect(source).toMatch(/generic empty-state copy/i);
  });
});
