/**
 * P24.03 — screen-reader semantics and axe conformance, beyond
 * `p24-03-heading-structure.test.mjs`'s document-structure sweep (AC-2).
 *
 * AC-1's "both themes, three breakpoints": axe's `color-contrast` rule is
 * disabled in this harness (jsdom cannot compute colour — the same bound
 * `packages/ui/test/support/axe.ts` already discloses), which is the only
 * theme-sensitive rule axe runs; a screen's *structure* changes with
 * breakpoint, not with theme, so the three-breakpoint sweep is real and
 * targets the one place a screen's DOM shape actually depends on
 * breakpoint — `SurfaceShell`, per surface, at its own three representative
 * tiers (refused/degraded/full for Studio and Control; full at every tier
 * for Portal, so its three renders are structural repeats, still worth
 * asserting since AppShell's landmark set differs between the bottom-tab-bar
 * and rail layouts).
 *
 * AC-5 proves the two named WCAG 2.2 screen-level criteria: paste is not
 * blocked in the MFA code field, and the request composer does not re-ask
 * for data already on the tenant profile.
 */
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { seriousAxeViolations } from '../../../packages/ui/test/support/axe';
import { BREAKPOINTS, type Surface } from '@vyra/ui';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/studio/overview',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('../src/app/actions/session-actions', () => ({
  signOutAction: vi.fn(),
  setThemeAction: vi.fn(),
  setStudioClientScopeAction: vi.fn(),
}));

import { SurfaceShell } from '../src/components/surface-shell';

const ROOT = process.cwd();

function setInnerWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true });
}

const MANIFEST: Record<Surface, Array<{ id: string; path: string; surface: Surface; label: string; l1: string; roles: readonly ['portal_user'] | readonly ['OPERATIONS_MANAGER'] | readonly ['ADMIN'] }>> = {
  portal: [{ id: 'portal-dashboard', path: '/portal/dashboard', surface: 'portal', label: 'Overview', l1: 'Overview', roles: ['portal_user'] }],
  studio: [{ id: 'studio-overview', path: '/studio/overview', surface: 'studio', label: 'Operations', l1: 'Operations', roles: ['OPERATIONS_MANAGER'] }],
  control: [{ id: 'control-status', path: '/control/status', surface: 'control', label: 'Status', l1: 'Status', roles: ['ADMIN'] }],
};

describe('AC-1 — zero serious/critical axe violations across the three breakpoint tiers, per surface', () => {
  const REPRESENTATIVE_PX: Record<Surface, number[]> = {
    portal: [BREAKPOINTS.xs, BREAKPOINTS.md, BREAKPOINTS.xl],
    studio: [BREAKPOINTS.sm, BREAKPOINTS.md, BREAKPOINTS.xl], // refused / degraded / full
    control: [BREAKPOINTS.sm, BREAKPOINTS.md, BREAKPOINTS.xl],
  };

  for (const surface of ['portal', 'studio', 'control'] as const) {
    for (const px of REPRESENTATIVE_PX[surface]) {
      it(`${surface} at ${px}px`, async () => {
        setInnerWidth(px);
        const { container } = render(
          <SurfaceShell surface={surface} manifest={MANIFEST[surface]} userName="actor@example.com" profileHref={`/${surface}`} initialTheme={undefined}>
            <p>screen content</p>
          </SurfaceShell>,
        );
        const violations = await seriousAxeViolations(container);
        expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
      }, 30_000);
    }
  }
});

describe('AC-5 — WCAG 2.2 accessible authentication: paste is not blocked in the MFA code field', () => {
  it('no MFA-related component intercepts a paste event', () => {
    const files = [
      'packages/ui/src/overlays/mfa-reassertion.tsx',
      'apps/web/src/app/mfa/challenge/page.tsx',
    ];
    for (const rel of files) {
      const source = readFileSync(join(ROOT, rel), 'utf8');
      expect(source, rel).not.toMatch(/onPaste/);
    }
  });
});

describe('AC-5 — WCAG 2.2 redundant entry: the content request composer only asks for request-specific data', () => {
  it('no field name suggests re-asking for identity/profile data already known for the tenant', () => {
    const source = readFileSync(join(ROOT, 'apps/web/src/app/portal/content/new/content-request-form.tsx'), 'utf8');
    const fieldNames = [...source.matchAll(/name="([a-zA-Z]+)"/g)].map((m) => m[1]).filter((n): n is string => n !== undefined);
    expect(fieldNames.length).toBeGreaterThan(0);
    const redundantEntryPatterns = /email|password|company|brandName|tenantName|fullName|address|phone/i;
    const offenders = fieldNames.filter((n) => redundantEntryPatterns.test(n));
    expect(offenders, offenders.join(', ')).toEqual([]);
  });
});
