/**
 * P15.21 AC-1/AC-5, EX-P15-07 — `SurfaceShell` (`apps/web/src/components/
 * surface-shell.tsx`) is P15's own composition of P20's already-built
 * responsive primitives (`packages/ui/src/shell/responsive-shell.tsx`,
 * exhaustively unit-tested at the primitive level by
 * `packages/ui/test/responsive-shell.dom.test.tsx`). This suite proves the
 * *wiring* — that `SurfaceShell` actually reaches `ResponsiveShellGate` /
 * `BottomTabBar` at the declared breakpoints (`BREAKPOINTS`,
 * `packages/ui/src/tokens/scales.ts`) for Portal, Studio and Control, per
 * `VYRA_PRODUCT_EXPERIENCE.md` §22.1's per-surface commitment — not the
 * primitives' own internal correctness again.
 */
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { translate, BREAKPOINTS, type Surface } from '@vyra/ui';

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

const MANIFEST_BY_SURFACE = {
  portal: [
    { id: 'portal-dashboard', path: '/portal/dashboard', surface: 'portal' as const, label: 'Overview', l1: 'Overview', roles: ['portal_user'] as const },
    { id: 'portal-content', path: '/portal/content', surface: 'portal' as const, label: 'Content', l1: 'Content', roles: ['portal_user'] as const },
    { id: 'portal-calendar', path: '/portal/calendar', surface: 'portal' as const, label: 'Calendar', l1: 'Calendar', roles: ['portal_user'] as const },
    { id: 'portal-performance', path: '/portal/performance', surface: 'portal' as const, label: 'Performance', l1: 'Performance', roles: ['portal_user'] as const },
    { id: 'portal-plan', path: '/portal/account/plan', surface: 'portal' as const, label: 'Account', l1: 'Account', roles: ['portal_user'] as const },
  ],
  studio: [
    { id: 'studio-overview', path: '/studio/overview', surface: 'studio' as const, label: 'Operations', l1: 'Operations', roles: ['OPERATIONS_MANAGER'] as const },
  ],
  control: [
    { id: 'control-status', path: '/control/status', surface: 'control' as const, label: 'Status', l1: 'Status', roles: ['ADMIN'] as const },
  ],
};

function setInnerWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true });
}

function renderShell(surface: Surface) {
  return render(
    <SurfaceShell
      surface={surface}
      manifest={MANIFEST_BY_SURFACE[surface]}
      userName="actor@example.com"
      profileHref={`/${surface}`}
      initialTheme={undefined}
    >
      <p data-testid="screen-content">real screen content</p>
    </SurfaceShell>,
  );
}

afterEach(() => {
  setInnerWidth(BREAKPOINTS.xl);
});

describe('P15.21 AC-1 — SurfaceShell reaches the responsive gate at the declared breakpoints', () => {
  it('Portal renders its children at the smallest breakpoint (xs) — full support per §22.1', () => {
    setInnerWidth(BREAKPOINTS.xs);
    renderShell('portal');
    expect(screen.getByTestId('screen-content')).toBeInTheDocument();
    expect(screen.queryByText(translate('responsive.refusalTitle'))).not.toBeInTheDocument();
  });

  it('Portal renders a bottom tab bar with at most 5 items at xs', () => {
    setInnerWidth(BREAKPOINTS.xs);
    renderShell('portal');
    const bar = screen.getByRole('navigation', { name: translate('responsive.bottomTabBar') });
    expect(bar.querySelectorAll('a').length).toBeLessThanOrEqual(5);
  });

  it('Studio shows the designed refusal, not its children, below md (xs) — not supported per §22.1', () => {
    setInnerWidth(BREAKPOINTS.xs);
    renderShell('studio');
    expect(screen.getByText(translate('responsive.refusalTitle'))).toBeInTheDocument();
    expect(screen.queryByTestId('screen-content')).not.toBeInTheDocument();
  });

  it('Control shows the designed refusal below md (sm) — not supported per §22.1', () => {
    setInnerWidth(BREAKPOINTS.sm);
    renderShell('control');
    expect(screen.getByText(translate('responsive.refusalTitle'))).toBeInTheDocument();
    expect(screen.queryByTestId('screen-content')).not.toBeInTheDocument();
  });

  it('Studio renders its children normally at its committed minimum (lg) — full support per §22.1', () => {
    setInnerWidth(BREAKPOINTS.lg);
    renderShell('studio');
    expect(screen.getByTestId('screen-content')).toBeInTheDocument();
    expect(screen.queryByText(translate('responsive.refusalTitle'))).not.toBeInTheDocument();
  });

  it('Control renders its children, degraded, at md (between refusal and full support) per §22.1', () => {
    setInnerWidth(BREAKPOINTS.md);
    renderShell('control');
    expect(screen.getByTestId('screen-content')).toBeInTheDocument();
    expect(screen.queryByText(translate('responsive.refusalTitle'))).not.toBeInTheDocument();
  });

  it('P24.01 AC-3 — the degraded mode is stated to the user with a banner at md', () => {
    setInnerWidth(BREAKPOINTS.md);
    renderShell('control');
    expect(screen.getByText(translate('shell.degradedMode'))).toBeInTheDocument();
  });

  it('P24.01 AC-3 — the degraded-mode banner is absent once a surface reaches its full breakpoint (lg)', () => {
    setInnerWidth(BREAKPOINTS.lg);
    renderShell('studio');
    expect(screen.queryByText(translate('shell.degradedMode'))).not.toBeInTheDocument();
  });
});
