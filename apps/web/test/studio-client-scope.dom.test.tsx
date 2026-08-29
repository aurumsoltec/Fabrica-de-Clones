/**
 * P22.01 AC-2, AC-3, AC-5 — the persistent Studio client-scope selector,
 * the disabled-with-reason state for client-scoped rail items with no
 * client selected, and the `Acting on behalf of` banner precondition.
 */
import '@testing-library/jest-dom/vitest';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { translate, BREAKPOINTS, type Surface } from '@vyra/ui';

vi.mock('server-only', () => ({}));

const nav = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  currentSearch: new URLSearchParams(),
  currentPath: '/studio/production/scripts',
}));

vi.mock('next/navigation', () => ({
  usePathname: () => nav.currentPath,
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  useSearchParams: () => nav.currentSearch,
}));

vi.mock('../src/app/actions/session-actions', () => ({
  signOutAction: vi.fn(),
  setThemeAction: vi.fn(),
  setStudioClientScopeAction: vi.fn(),
}));

import { SurfaceShell } from '../src/components/surface-shell';

const MANIFEST = [
  { id: 'studio-overview', path: '/studio/overview', surface: 'studio' as const, label: 'Operações', l1: 'Operations', roles: ['OPERATIONS_MANAGER'] as const },
  { id: 'studio-script', path: '/studio/production/scripts', surface: 'studio' as const, label: 'Roteiros', l1: 'Production', l2: 'Scripts', roles: ['OPERATIONS_MANAGER'] as const },
  { id: 'studio-calendar', path: '/studio/distribution/calendar', surface: 'studio' as const, label: 'Calendário', l1: 'Distribution', roles: ['OPERATIONS_MANAGER'] as const },
];

function setInnerWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true });
}

function renderStudio(opts?: { tenantId?: string; path?: string }) {
  nav.currentSearch = new URLSearchParams(opts?.tenantId ? { tenantId: opts.tenantId } : {});
  nav.currentPath = opts?.path ?? '/studio/production/scripts';
  return render(
    <SurfaceShell
      surface={'studio' as Surface}
      manifest={MANIFEST}
      userName="op@example.com"
      profileHref="/studio/overview"
      initialTheme={undefined}
      studioClientScope={{ options: [{ value: 't-1', label: 'Acme Co' }], initialTenantId: undefined }}
    >
      <p data-testid="screen-content">real screen content</p>
    </SurfaceShell>,
  );
}

describe('P22.01 AC-3 — client-scoped rail items disable with a reason, not hidden', () => {
  it('a Production rail item is disabled with the reason when no client is scoped', () => {
    setInnerWidth(BREAKPOINTS.xl);
    renderStudio();
    const rail = within(screen.getByRole('navigation'));
    const item = rail.getByText('Roteiros').closest('[data-disabled="true"]');
    expect(item).toBeTruthy();
    expect(item).toHaveTextContent(translate('studioScope.disabledReason'));
  });

  it('the same item becomes a real link once a client is scoped, with the scope folded into the href', () => {
    setInnerWidth(BREAKPOINTS.xl);
    renderStudio({ tenantId: 't-1' });
    const rail = within(screen.getByRole('navigation'));
    const link = rail.getByText('Roteiros').closest('a');
    expect(link).toBeTruthy();
    expect(link?.getAttribute('href')).toBe('/studio/production/scripts?tenantId=t-1');
  });

  it('a cross-tenant (Distribution) rail item is never disabled by the client scope', () => {
    setInnerWidth(BREAKPOINTS.xl);
    renderStudio();
    const rail = within(screen.getByRole('navigation'));
    const link = rail.getByText('Calendário').closest('a');
    expect(link).toBeTruthy();
    expect(link?.getAttribute('href')).toBe('/studio/distribution/calendar');
  });
});

describe('P22.01 AC-5 — the "Acting on behalf of" banner is a precondition, not a decoration', () => {
  it('does not render with no client scoped', () => {
    setInnerWidth(BREAKPOINTS.xl);
    renderStudio();
    expect(screen.queryByText(translate('studioScope.actingOnBehalf', undefined, { client: 'Acme Co' }))).not.toBeInTheDocument();
  });

  it('renders on a client-scoped screen once a client is scoped', () => {
    setInnerWidth(BREAKPOINTS.xl);
    renderStudio({ tenantId: 't-1' });
    expect(screen.getByText(translate('studioScope.actingOnBehalf', undefined, { client: 'Acme Co' }))).toBeInTheDocument();
  });

  it('does not render on a cross-tenant-by-default screen even when a client is scoped', () => {
    setInnerWidth(BREAKPOINTS.xl);
    renderStudio({ tenantId: 't-1', path: '/studio/distribution/calendar' });
    expect(screen.queryByText(translate('studioScope.actingOnBehalf', undefined, { client: 'Acme Co' }))).not.toBeInTheDocument();
  });
});
