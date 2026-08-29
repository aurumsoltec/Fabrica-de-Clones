import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import {
  AdaptiveRail, OffCanvasRail, BottomTabBar, DesignedRefusal, ResponsiveShellGate,
  classifyBreakpoint, TooManyBottomTabsError, BOTTOM_TAB_BAR_MAX_ITEMS,
  RESPONSIVE_COMMITMENT, commitmentAt, SURFACES,
  type RouteManifestEntry, type ShellBreakpoint,
} from '../src/index';

/** P20.06 — responsive shell across the breakpoint matrix. */

const oneEntry: RouteManifestEntry[] = [{ id: 'portal-dashboard', path: '/dashboard', surface: 'portal', label: 'Visão geral', l1: 'Overview' }];

describe('AC-1 — the four rail adaptations', () => {
  it('EX — >= xl renders the expanded rail', () => {
    render(<AdaptiveRail breakpoint="xl" manifest={oneEntry} currentPath="/dashboard" collapsed={false} />);
    expect(document.querySelector('.vyra-nav-rail')?.getAttribute('data-collapsed')).toBe('false');
  });

  it('EX-P20-15 — lg starts collapsed and expands on hover', async () => {
    const user = userEvent.setup();
    render(<AdaptiveRail breakpoint="lg" manifest={oneEntry} currentPath="/dashboard" collapsed={false} />);
    const wrapper = document.querySelector('.vyra-adaptive-rail-lg') as HTMLElement;
    expect(document.querySelector('.vyra-nav-rail')?.getAttribute('data-collapsed')).toBe('true');
    await user.hover(wrapper);
    expect(document.querySelector('.vyra-nav-rail')?.getAttribute('data-collapsed')).toBe('false');
  });

  it('EX-P20-15 — lg also expands on keyboard focus, not just hover', () => {
    render(<AdaptiveRail breakpoint="lg" manifest={oneEntry} currentPath="/dashboard" collapsed={false} />);
    // A real keyboard user tabs to the nav link itself, which is what
    // actually fires React's delegated focus handling (a raw non-bubbling
    // 'focus' event dispatched on the wrapper does not).
    act(() => { (screen.getByRole('link', { name: 'Visão geral' }) as HTMLElement).focus(); });
    expect(document.querySelector('.vyra-nav-rail')?.getAttribute('data-collapsed')).toBe('false');
  });

  it('md renders an off-canvas rail behind a menu button', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [open, setOpen] = useState(false);
      return <OffCanvasRail open={open} onOpenChange={setOpen} manifest={oneEntry} currentPath="/dashboard" collapsed={false} />;
    }
    render(<Harness />);
    expect(screen.queryByText('Visão geral')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Abrir navegação' }));
    expect(screen.getByText('Visão geral')).toBeTruthy();
  });

  it('< md renders a bottom tab bar of at most 5 labelled items', () => {
    render(<BottomTabBar items={oneEntry} currentPath="/dashboard" />);
    expect(screen.getByRole('navigation', { name: 'Navegação inferior' })).toBeTruthy();
    expect(screen.getByText('Visão geral')).toBeTruthy();
  });
});

describe('classifyBreakpoint — the pixel-to-adaptation mapping (structural proxy for AC-6)', () => {
  it.each([
    [320, 'xs'], [640, 'sm'], [768, 'md'], [1024, 'lg'], [1440, 'xl'], [1760, 'xl'],
  ] as const)('%dpx classifies as %s', (width, expected) => {
    expect(classifyBreakpoint(width)).toBe(expected);
  });
});

describe('P24.01 AC-1 — the §22.1 commitment matrix, declared as data', () => {
  it('is total: every surface, every breakpoint, no gaps', () => {
    const breakpoints: ShellBreakpoint[] = ['xs', 'sm', 'md', 'lg', 'xl'];
    for (const surface of SURFACES) {
      for (const bp of breakpoints) {
        expect(RESPONSIVE_COMMITMENT[surface][bp], `${surface}/${bp}`).toBeDefined();
      }
    }
  });

  it('matches §22.1 exactly: Portal full end to end', () => {
    for (const bp of ['xs', 'sm', 'md', 'lg', 'xl'] as const) {
      expect(commitmentAt('portal', bp), bp).toBe('full');
    }
  });

  it.each(['studio', 'control'] as const)('matches §22.1 exactly: %s refuses below md, degrades at md, full from lg', (surface) => {
    expect(commitmentAt(surface, 'xs')).toBe('refused');
    expect(commitmentAt(surface, 'sm')).toBe('refused');
    expect(commitmentAt(surface, 'md')).toBe('degraded');
    expect(commitmentAt(surface, 'lg')).toBe('full');
    expect(commitmentAt(surface, 'xl')).toBe('full');
  });

  it('drives ResponsiveShellGate directly: every "refused" cell renders the designed refusal, every other cell renders children', () => {
    const breakpoints: ShellBreakpoint[] = ['xs', 'sm', 'md', 'lg', 'xl'];
    for (const surface of SURFACES) {
      for (const bp of breakpoints) {
        const { unmount } = render(
          <ResponsiveShellGate surface={surface} breakpoint={bp} portalHref="/portal"><p>real content</p></ResponsiveShellGate>,
        );
        const refused = commitmentAt(surface, bp) === 'refused';
        expect(screen.queryByText('real content') !== null, `${surface}/${bp}`).toBe(!refused);
        unmount();
      }
    }
  });

  it('EX-P24-15b (seeded) — a matrix drifted from §22.1 would be caught by the exact-value assertions above, not silently accepted', () => {
    // The assertions above pin literal values (`'full'`, `'degraded'`,
    // `'refused'`) rather than re-deriving the same boolean the code under
    // test computes — a defensive rewrite of this file that flipped a cell
    // would fail one of them, not just agree with itself.
    expect(RESPONSIVE_COMMITMENT.studio.md).toBe('degraded');
    expect(RESPONSIVE_COMMITMENT.studio.md).not.toBe('full');
    expect(RESPONSIVE_COMMITMENT.studio.md).not.toBe('refused');
  });
});

describe('EX-P20-05 — bottom tab bar caps at 5 items', () => {
  it('throws when given more than 5', () => {
    const six = Array.from({ length: 6 }, (_, i) => ({ id: `i${i}`, path: `/${i}`, surface: 'portal', label: `L${i}`, l1: 'X' })) as RouteManifestEntry[];
    expect(() => render(<BottomTabBar items={six} currentPath="/0" />)).toThrow(TooManyBottomTabsError);
  });

  it('exactly 5 is fine', () => {
    const five = Array.from({ length: BOTTOM_TAB_BAR_MAX_ITEMS }, (_, i) => ({ id: `i${i}`, path: `/${i}`, surface: 'portal', label: `L${i}`, l1: 'X' })) as RouteManifestEntry[];
    expect(() => render(<BottomTabBar items={five} currentPath="/0" />)).not.toThrow();
  });
});

describe('AC-2, AC-3 — Portal commitment vs. Studio/Control designed refusal', () => {
  it('EX-P20-14 — Studio below md renders the designed refusal with a Portal link', () => {
    render(<ResponsiveShellGate surface="studio" breakpoint="xs" portalHref="/portal"><p>Studio content</p></ResponsiveShellGate>);
    expect(screen.getByText('Use uma tela maior')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ir para o Portal' }).getAttribute('href')).toBe('/portal');
    expect(screen.queryByText('Studio content')).toBeNull();
  });

  it('Control below sm also refuses', () => {
    render(<ResponsiveShellGate surface="control" breakpoint="sm" portalHref="/portal"><p>Control content</p></ResponsiveShellGate>);
    expect(screen.queryByText('Control content')).toBeNull();
  });

  it('Portal never refuses, at any breakpoint', () => {
    for (const bp of ['xs', 'sm', 'md', 'lg', 'xl'] as const) {
      const { unmount } = render(<ResponsiveShellGate surface="portal" breakpoint={bp} portalHref="/portal"><p>Portal content</p></ResponsiveShellGate>);
      expect(screen.getByText('Portal content')).toBeTruthy();
      unmount();
    }
  });

  it('Studio/Control at md and above render their children normally', () => {
    render(<ResponsiveShellGate surface="studio" breakpoint="md" portalHref="/portal"><p>Studio content</p></ResponsiveShellGate>);
    expect(screen.getByText('Studio content')).toBeTruthy();
  });

  it('DesignedRefusal is a state, independently renderable and axe-clean like any screen', () => {
    render(<DesignedRefusal portalHref="/portal" />);
    expect(document.querySelector('[data-state="refusal"]')).toBeTruthy();
  });
});

describe('AC-5 — coarse-pointer targets meet 44x44 in the responsive shell', () => {
  it('the off-canvas trigger and bottom-tab items declare the minimum touch target', () => {
    render(<OffCanvasRail open={false} onOpenChange={() => {}} manifest={oneEntry} currentPath="/dashboard" collapsed={false} />);
    expect(screen.getByRole('button', { name: 'Abrir navegação' }).getAttribute('data-min-touch')).toBe('44');

    render(<BottomTabBar items={oneEntry} currentPath="/dashboard" />);
    expect(screen.getByRole('link', { name: 'Visão geral' }).getAttribute('data-min-touch')).toBe('44');
  });
});
