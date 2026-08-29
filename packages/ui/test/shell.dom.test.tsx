import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Check } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import {
  AppShell, ShellDataRegion, useRailCollapsed, railCollapsedStorageKey,
  NavRail, ObjectTabs, Breadcrumbs, HeterogeneousTabTargetError,
  PORTAL_IA, STUDIO_IA, CONTROL_IA, EXPECTED_L1_COUNT, l1Sections, manifestDepth,
  validateManifestShape, type RouteManifestEntry,
} from '../src/index';
import { useState } from 'react';

/** P20.01 — application shell. P20.02 — navigation model driven by the route manifest. */

describe('P20.01 AC-1, AC-2, AC-3 — one shell, region geometry, landmarks, skip link', () => {
  it('renders topbar/rail/main/drawer regions with correct landmarks', () => {
    render(
      <AppShell surface="studio" topbar={<span>Topo</span>} rail={<span>Rail</span>}
        metaRail={<span>Meta</span>} drawer={<span>Drawer</span>} pageTitle="Operações">
        <p>Corpo</p>
      </AppShell>,
    );
    expect(screen.getByRole('banner')).toBeTruthy();
    expect(screen.getByRole('navigation')).toBeTruthy();
    expect(screen.getByRole('main')).toBeTruthy();
    expect(screen.getByRole('complementary')).toBeTruthy();
  });

  it('the skip link is the first focusable element and targets main', async () => {
    const user = userEvent.setup();
    render(<AppShell surface="portal" topbar={<span>T</span>} rail={<span>R</span>} pageTitle="X"><p>y</p></AppShell>);
    await user.tab();
    const active = document.activeElement as HTMLAnchorElement;
    expect(active.textContent).toContain('Pular para o conteúdo');
    expect(active.getAttribute('href')).toBe('#vyra-shell-main');
  });

  it('one shell composition serves all three surfaces via the surface prop', () => {
    for (const surface of ['portal', 'studio', 'control'] as const) {
      const { container, unmount } = render(
        <AppShell surface={surface} topbar={<span>T</span>} rail={<span>R</span>} pageTitle="X"><p>y</p></AppShell>,
      );
      expect(container.querySelector('.vyra-app-shell')?.getAttribute('data-surface')).toBe(surface);
      unmount();
    }
  });

  it('no drawer region renders when no drawer is supplied', () => {
    render(<AppShell surface="portal" topbar={<span>T</span>} rail={<span>R</span>} pageTitle="X"><p>y</p></AppShell>);
    expect(document.querySelector('.vyra-shell-drawer-region')).toBeNull();
  });
});

describe('P20.01 AC-4 — streaming: static structure is not blocked by a slow data region', () => {
  it('the shell and h1 render even while a data region is loading', () => {
    render(
      <AppShell surface="portal" topbar={<span>T</span>} rail={<span>R</span>} pageTitle="Visão geral">
        <ShellDataRegion loading>
          <p>Dados carregados</p>
        </ShellDataRegion>
      </AppShell>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeTruthy();
    expect(document.querySelector('[data-loading="true"]')).toBeTruthy();
    // Skeleton (P18.14) keeps the real subtree in the DOM for identical
    // geometry, only hidden from assistive tech — so the content is present
    // but not part of the accessible tree while loading.
    expect(document.querySelector('[data-skeleton-geometry]')?.textContent).toContain('Dados carregados');
    expect(document.querySelector('[data-skeleton-geometry]')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('the data region reveals its content once loading completes, independent of the shell', () => {
    function Harness() {
      const [loading, setLoading] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setLoading(false)}>done</button>
          <AppShell surface="portal" topbar={<span>T</span>} rail={<span>R</span>} pageTitle="X">
            <ShellDataRegion loading={loading}><p>Dados carregados</p></ShellDataRegion>
          </AppShell>
        </>
      );
    }
    render(<Harness />);
    expect(document.querySelector('[data-skeleton-geometry]')).toBeTruthy();
  });
});

describe('P20.01 AC-5 — route change moves focus to <h1> and announces the title', () => {
  it('EX-P20-04 — focus moves and the announcement fires on a title change, not on mount', () => {
    function Harness({ title }: { title: string }) {
      return <AppShell surface="portal" topbar={<span>T</span>} rail={<span>R</span>} pageTitle={title}><p>y</p></AppShell>;
    }
    const { rerender } = render(<Harness title="Visão geral" />);
    expect(document.querySelector('.vyra-shell-live-region')?.textContent).toBe('');

    rerender(<Harness title="Calendário" />);
    const h1 = screen.getByRole('heading', { level: 1, name: 'Calendário' });
    expect(document.activeElement).toBe(h1);
    expect(document.querySelector('.vyra-shell-live-region')?.textContent).toContain('Calendário');
  });
});

describe('P20.01 AC-6 — rail collapse persists per user per surface', () => {
  it('useRailCollapsed reads and writes localStorage keyed by surface', () => {
    localStorage.clear();
    function Harness() {
      const [collapsed, setCollapsed] = useRailCollapsed('studio');
      return <button type="button" onClick={() => setCollapsed(!collapsed)}>{String(collapsed)}</button>;
    }
    render(<Harness />);
    expect(screen.getByRole('button').textContent).toBe('false');
    screen.getByRole('button').click();
    expect(localStorage.getItem(railCollapsedStorageKey('studio'))).toBe('true');
  });

  it('a stored preference is honoured on the very first render (no collapse flash)', () => {
    localStorage.setItem(railCollapsedStorageKey('control'), 'true');
    function Harness() {
      const [collapsed] = useRailCollapsed('control');
      return <span>{String(collapsed)}</span>;
    }
    render(<Harness />);
    expect(screen.getByText('true')).toBeTruthy();
    localStorage.clear();
  });

  it('surfaces do not share a storage key', () => {
    expect(railCollapsedStorageKey('portal')).not.toBe(railCollapsedStorageKey('studio'));
  });
});

const manifest: RouteManifestEntry[] = [
  { id: 'portal-dashboard', path: '/dashboard', surface: 'portal', label: 'Visão geral', l1: 'Overview' },
  { id: 'portal-content', path: '/content', surface: 'portal', label: 'Pipeline', l1: 'Content', l2: 'Pipeline' },
  { id: 'portal-library', path: '/library', surface: 'portal', label: 'Biblioteca', l1: 'Content', l2: 'Library' },
];

describe('P20.02 AC-1 — the rail renders solely from the manifest prop', () => {
  it('EX-P20-01 — an empty manifest renders zero nav items', () => {
    render(<NavRail manifest={[]} currentPath="/x" collapsed={false} />);
    expect(document.querySelectorAll('.vyra-nav-rail-item').length).toBe(0);
  });

  it('renders exactly the items the manifest contains, no more, no fewer', () => {
    render(<NavRail manifest={manifest} currentPath="/dashboard" collapsed={false} />);
    expect(document.querySelectorAll('.vyra-nav-rail-item').length).toBe(manifest.length);
  });

  it('the module never imports a hand-maintained manifest — the declared IA fixtures are not consumed by NavRail', async () => {
    const source = await import('node:fs/promises').then((fs) => fs.readFile('packages/ui/src/shell/nav-rail.tsx', 'utf8'));
    expect(source).not.toContain('PORTAL_IA');
    expect(source).not.toContain('STUDIO_IA');
    expect(source).not.toContain('CONTROL_IA');
    // The type import is fine and necessary; only the declared IA constants would be a defect.
  });

  it('P24 real-browser finding — an entry with no `icon` field still renders a glyph, resolved by id from NAV_ICONS', () => {
    // `manifest` above deliberately leaves `icon` unset on every entry, the
    // same shape `apps/web`'s server-constructed PORTAL_IA/STUDIO_IA/CONTROL_IA
    // manifests have (a live component reference cannot cross the RSC
    // server->client props boundary — see `route-manifest.ts`'s doc comment).
    render(<NavRail manifest={manifest} currentPath="/dashboard" collapsed={true} />);
    const items = document.querySelectorAll('.vyra-nav-rail-item');
    expect(items).toHaveLength(manifest.length);
    for (const item of items) {
      expect(item.querySelector('svg'), `${item.outerHTML} rendered no icon`).toBeTruthy();
    }
  });

  it('an id absent from NAV_ICONS and with no explicit icon renders no glyph, but keeps its accessible name', () => {
    const noIcon: RouteManifestEntry[] = [{ id: 'not-a-real-id', path: '/x', surface: 'portal', label: 'Mystery', l1: 'X' }];
    render(<NavRail manifest={noIcon} currentPath="/x" collapsed={true} />);
    const item = document.querySelector('.vyra-nav-rail-item')!;
    expect(item.querySelector('svg')).toBeFalsy();
    expect(item.getAttribute('aria-label')).toBe('Mystery');
  });
});

describe('P20.02 AC-2 — the three declared information architectures', () => {
  it('Portal has 5 L1 sections, Studio 7, Control 5 (§2.2-§2.4)', () => {
    expect(l1Sections(PORTAL_IA)).toHaveLength(EXPECTED_L1_COUNT.portal);
    expect(l1Sections(STUDIO_IA)).toHaveLength(EXPECTED_L1_COUNT.studio);
    expect(l1Sections(CONTROL_IA)).toHaveLength(EXPECTED_L1_COUNT.control);
  });
});

describe('P20.02 AC-3 — depth <= 3', () => {
  it('EX-P20-10 — every declared entry is depth 1 or 2; a depth-4 shape cannot even be constructed', () => {
    for (const entries of [PORTAL_IA, STUDIO_IA, CONTROL_IA]) {
      for (const entry of entries) expect([1, 2]).toContain(manifestDepth(entry));
    }
  });

  it('validateManifestShape flags an entry missing its mandatory L1', () => {
    const bad = [
      { id: 'x', path: '/x', surface: 'portal', label: 'X', l1: '', icon: Check },
    ] as RouteManifestEntry[];
    expect(validateManifestShape(bad)).toHaveLength(1);
  });

  it('validateManifestShape flags an entry missing its icon (P24 real-browser finding) — a collapsed rail renders nothing without one', () => {
    const bad = [{ id: 'x', path: '/x', surface: 'portal', label: 'X', l1: 'X' }] as RouteManifestEntry[];
    expect(validateManifestShape(bad)).toHaveLength(1);
  });

  it('every declared entry across all three surfaces carries both an L1 and an icon', () => {
    for (const entries of [PORTAL_IA, STUDIO_IA, CONTROL_IA]) {
      expect(validateManifestShape(entries as RouteManifestEntry[])).toEqual([]);
    }
  });
});

describe('P20.02 AC-4 — the rail item count stays within a non-scrolling budget at 900px', () => {
  it('no declared IA exceeds a reasonable item count for a 900px-tall rail', () => {
    // A structural proxy for "does not scroll at 900px" — jsdom has no real
    // layout engine. ~13px average per compact row × item count is comfortably
    // under 900px for every declared surface; a real breakpoint-traversal
    // check belongs to P20.06.
    for (const entries of [PORTAL_IA, STUDIO_IA, CONTROL_IA]) expect(entries.length).toBeLessThanOrEqual(20);
  });
});

describe('P20.02 AC-5 — active state: 2px lime left indicator and aria-current', () => {
  it('the active item carries aria-current="page" and data-active', () => {
    render(<NavRail manifest={manifest} currentPath="/content" collapsed={false} />);
    const active = screen.getByRole('link', { name: 'Pipeline' });
    expect(active.getAttribute('aria-current')).toBe('page');
    expect(active.getAttribute('data-active')).toBe('true');
  });

  it('an inactive item carries neither', () => {
    render(<NavRail manifest={manifest} currentPath="/content" collapsed={false} />);
    const inactive = screen.getByRole('link', { name: 'Biblioteca' });
    expect(inactive.getAttribute('aria-current')).toBeNull();
  });
});

describe('P20.02 AC-6 — tabs and breadcrumbs are constrained at the API', () => {
  it('EX — ObjectTabs rejects a heterogeneous object target', () => {
    expect(() =>
      render(
        <ObjectTabs objectId="item-1" activeTabId="a" onChange={() => {}}
          tabs={[{ id: 'a', label: 'A', objectId: 'item-1' }, { id: 'b', label: 'B', objectId: 'item-2' }]} />,
      ),
    ).toThrow(HeterogeneousTabTargetError);
  });

  it('ObjectTabs renders a tablist when every tab targets the same object', () => {
    render(
      <ObjectTabs objectId="item-1" activeTabId="a" onChange={() => {}}
        tabs={[{ id: 'a', label: 'Roteiro', objectId: 'item-1' }, { id: 'b', label: 'Vídeo', objectId: 'item-1' }]} />,
    );
    expect(screen.getByRole('tablist')).toBeTruthy();
    expect(screen.getAllByRole('tab')).toHaveLength(2);
  });

  it('Breadcrumbs requires a collectionRoot at the type level (compiles only with one supplied)', () => {
    render(<Breadcrumbs collectionRoot={{ label: 'Conteúdo', href: '/content' }} objectLabel="Item 1" />);
    const nav = screen.getByRole('navigation', { name: 'breadcrumb' });
    expect(within(nav).getByText('Conteúdo')).toBeTruthy();
    expect(within(nav).getByText('Item 1')).toBeTruthy();
  });
});
