'use client';

import { useState, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  AccountMenu,
  AdaptiveRail,
  AppShell,
  Banner,
  BottomTabBar,
  CommandPalette,
  NotificationBell,
  NotificationPanel,
  OffCanvasRail,
  ResponsiveShellGate,
  Select,
  useRailCollapsed,
  usePaletteShortcut,
  useShellBreakpoint,
  commitmentAt,
  translate,
  type RouteManifestEntry,
  type Surface,
  type ThemePreference,
} from '@vyra/ui';
import { signOutAction, setThemeAction, setStudioClientScopeAction } from '../app/actions/session-actions';
import { isStudioClientScopedL1 } from '../lib/studio-scope';
import { StudioDegradedProvider } from '../lib/studio-degraded-context';

/**
 * The three route-group layouts' shared shell wrapper (P15.02, P15.21 AC-1).
 *
 * `AppShell`/`NavRail`/`AccountMenu`/the responsive shell primitives
 * (`AdaptiveRail`, `OffCanvasRail`, `BottomTabBar`, `ResponsiveShellGate`,
 * `useShellBreakpoint`) are all P20's, taken as-is (P15's boundary forbids
 * reinventing shell/navigation) — this session found them built in
 * `packages/ui/src/shell/responsive-shell.tsx` but never actually wired into
 * `apps/web`'s real shell, which left `VYRA_PRODUCT_EXPERIENCE.md` §22.1's
 * per-surface breakpoint commitment unimplemented in the running
 * application despite being fully built as a component. Wiring already-
 * built P20 primitives into P15's own shell composition is P15's job, not a
 * P20 rebuild.
 *
 * `manifest` arrives already filtered to the caller's session role — this
 * component performs no authorization decision of its own (C-14).
 *
 * P15.01 AC-3 — per-surface density: `comfortable` for Portal, `compact`
 * (PX's "dense") for Studio/Control, applied here as the one place `apps/web`
 * composes a surface, never branched inside a `packages/ui` component.
 *
 * P22.01 — the command palette (P20.03) and notification centre (P20.04)
 * were the same story: built in `packages/ui`, never wired here. Wired now
 * for every surface (the primitives are surface-generic); the palette's own
 * `corpusForSurface` already reduces Portal to navigation + content search,
 * so no per-surface branching is added here. The notification panel opens
 * with genuinely zero items on every surface: no notification-producing
 * backend route is contracted yet (`database-schema.md §3.7`'s
 * `notification` table has no reader), so this renders the primitive's own
 * `absent-by-design` empty state rather than inventing feed data.
 */
const SURFACE_DENSITY: Record<Surface, 'comfortable' | 'compact'> = {
  portal: 'comfortable',
  studio: 'compact',
  control: 'compact',
};

export interface StudioClientScopeOption {
  value: string;
  label: string;
}

export interface SurfaceShellProps {
  surface: Surface;
  manifest: readonly RouteManifestEntry[];
  /** Overrides the manifest-derived title — an object detail screen names the object, not its L1 section. */
  pageTitleOverride?: string;
  userName: string;
  profileHref: string;
  /** The theme cookie's value as `layout.tsx` read it server-side; `undefined` means "no explicit choice yet" (`system`). */
  initialTheme: 'dark' | 'light' | undefined;
  /**
   * §31.0's `Request content` / Twin chip / notification bell — Portal-only
   * chrome (P21.01 AC-1). `portal/layout.tsx` is the only caller that passes
   * this; Studio and Control render the topbar without it rather than this
   * component branching on `surface` to decide what belongs here (NG5).
   */
  portalExtras?: ReactNode;
  /**
   * P22.01 AC-1..AC-3 — Studio's persistent client-scope selector options and
   * its server-resolved current value (URL, falling back to the persisted
   * cookie — `resolveStudioTenantId`). `undefined` for Portal/Control, which
   * carry no client scope at all.
   */
  studioClientScope?: {
    options: readonly StudioClientScopeOption[];
    initialTenantId: string | undefined;
  };
  children: ReactNode;
}

/** AC-5's `<h1>` needs the *current page's* title; a layout only knows the manifest, so this derives it from whichever entry's path prefixes the current route. */
function derivePageTitle(manifest: readonly RouteManifestEntry[], pathname: string, surface: Surface): string {
  const exact = manifest.find((e) => e.path === pathname);
  if (exact) return exact.label;
  const prefixMatch = manifest.find((e) => pathname.startsWith(e.path.replace(/:[^/]+$/, '')));
  return prefixMatch?.label ?? surface;
}

function currentL1(manifest: readonly RouteManifestEntry[], pathname: string): string | undefined {
  const exact = manifest.find((e) => e.path === pathname);
  if (exact) return exact.l1;
  return manifest.find((e) => pathname.startsWith(e.path.replace(/:[^/]+$/, '')))?.l1;
}

/**
 * §22.2's bottom tab bar holds at most 5 items — Portal's own IA is exactly
 * five L1 sections (`EXPECTED_L1_COUNT.portal`, `route-manifest.ts`), so one
 * representative entry per L1 section (its first) is both under the limit
 * and a non-arbitrary choice: it mirrors the section boundary the rail
 * itself already groups by, rather than a hand-picked subset.
 */
function primaryEntryPerL1(manifest: readonly RouteManifestEntry[]): RouteManifestEntry[] {
  const seen = new Set<string>();
  const result: RouteManifestEntry[] = [];
  for (const entry of manifest) {
    if (seen.has(entry.l1)) continue;
    seen.add(entry.l1);
    result.push(entry);
  }
  return result;
}

function withTenantParam(path: string, tenantId: string): string {
  const [base, existingQuery] = path.split('?');
  const query = new URLSearchParams(existingQuery);
  query.set('tenantId', tenantId);
  return `${base}?${query.toString()}`;
}

/** P22.01 AC-2 — Studio's persistent client-scope selector, folded into the rail's own hrefs/disabled state below. */
function StudioClientScopeSelect({
  options,
  tenantId,
  onChange,
}: {
  options: readonly StudioClientScopeOption[];
  tenantId: string | undefined;
  onChange: (tenantId: string) => void;
}) {
  return (
    <Select
      name="studio-scope"
      label={translate('studioScope.label')}
      aria-label={translate('studioScope.label')}
      options={[{ value: '', label: translate('studioScope.crossTenant') }, ...options]}
      value={tenantId ?? ''}
      onChange={(event) => onChange(event.target.value)}
      className="vyra-shell-client-scope"
    />
  );
}

export function SurfaceShell({
  surface,
  manifest,
  pageTitleOverride,
  userName,
  profileHref,
  initialTheme,
  portalExtras,
  studioClientScope,
  children,
}: SurfaceShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  // `AdaptiveRail` (below) owns the actual collapse decision at `xl`/`lg`
  // (always-expanded / hover-expand — no manual override in its contract);
  // `collapsed` only still drives the plain `NavRail` this file no longer
  // renders directly. Kept rather than removed: `ASM-P20-03`'s stored
  // per-user preference is P20's own primitive, and this is not the place
  // to decide it is dead.
  const [collapsed, setCollapsed] = useRailCollapsed(surface);
  const [menuOpen, setMenuOpen] = useState(false);
  const [railOpen, setRailOpen] = useState(false);
  const [theme, setTheme] = useState<ThemePreference>(initialTheme ?? 'system');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  usePaletteShortcut(() => setPaletteOpen(true));
  const breakpoint = useShellBreakpoint();
  const pageTitle = pageTitleOverride ?? derivePageTitle(manifest, pathname, surface);
  const wordmark = surface === 'portal' ? translate('shell.wordmark') : translate('shell.wordmarkSurface', undefined, { surface });

  // P22.01 AC-2 — the URL is the live value once present; it is only ever
  // absent right after the operator lands via a bookmark or a rail item that
  // predates a selection, in which case the server-resolved cookie fallback
  // (`initialTenantId`) already carries it forward.
  const tenantId = surface === 'studio' ? searchParams.get('tenantId') || studioClientScope?.initialTenantId : undefined;

  function onScopeChange(nextTenantId: string) {
    void setStudioClientScopeAction(nextTenantId || null);
    const query = new URLSearchParams(searchParams.toString());
    if (nextTenantId) query.set('tenantId', nextTenantId);
    else query.delete('tenantId');
    router.push(`${pathname}?${query.toString()}`);
  }

  // AC-3 — disabled with the reason, never hidden: an operator must see the
  // capability exists and what it needs.
  const disabledReasonFor = (entry: RouteManifestEntry) =>
    surface === 'studio' && isStudioClientScopedL1(entry.l1) && !tenantId ? translate('studioScope.disabledReason') : undefined;

  // AC-2 — folds the active scope into every client-scoped entry's link so
  // navigating through the rail never silently drops it.
  const entryHref = (entry: RouteManifestEntry) =>
    surface === 'studio' && isStudioClientScopedL1(entry.l1) && tenantId ? withTenantParam(entry.path, tenantId) : entry.path;

  const rail =
    breakpoint === 'xs' || breakpoint === 'sm' ? null // §22.2 — bottom tab bar replaces the rail entirely below `md`.
    : breakpoint === 'md'
      ? <OffCanvasRail manifest={manifest} currentPath={pathname} collapsed={false} open={railOpen} onOpenChange={setRailOpen} entryHref={entryHref} disabledReasonFor={disabledReasonFor} />
      : <AdaptiveRail manifest={manifest} currentPath={pathname} collapsed={collapsed} breakpoint={breakpoint} entryHref={entryHref} disabledReasonFor={disabledReasonFor} />;

  // AC-5 — "Acting on behalf of" is only meaningful on the screens where the
  // operator can actually act for the scoped tenant (FR-S07): the three
  // client-scoped L1 sections, and only once a client is actually selected.
  const activeL1 = currentL1(manifest, pathname);
  const actingOnBehalfClient =
    surface === 'studio' && tenantId && activeL1 && isStudioClientScopedL1(activeL1)
      ? studioClientScope?.options.find((o) => o.value === tenantId)?.label
      : undefined;

  // P22.11 AC-5, PX §22.1's three-tier matrix (P24.01 AC-1 — read from the
  // declared `RESPONSIVE_COMMITMENT` matrix, not a second hand-written
  // copy of it): below `md` is `ResponsiveShellGate`'s own designed
  // refusal; `lg` and up is the full experience; `md` itself is the
  // missing middle tier — read plus single-object actions, boards/grids
  // rendered as lists — applied only to Studio/Control (Portal's `md`
  // layout is already its full experience, §22.2). Stated via the banner
  // below, never silent.
  const degraded = commitmentAt(surface, breakpoint) === 'degraded';

  return (
    <div className="vyra-density" data-density={SURFACE_DENSITY[surface]}>
      <AppShell
        surface={surface}
        pageTitle={pageTitle}
        topbar={
          <div className="vyra-shell-topbar-row">
            <button type="button" className="vyra-type-label-md" onClick={() => setCollapsed(!collapsed)}>
              {wordmark}
            </button>
            {portalExtras}
            {studioClientScope && (
              <StudioClientScopeSelect options={studioClientScope.options} tenantId={tenantId} onChange={onScopeChange} />
            )}
            <button type="button" className="vyra-shell-palette-trigger vyra-type-label-sm" onClick={() => setPaletteOpen(true)}>
              {translate('palette.trigger')}
            </button>
            <NotificationBell unreadCount={0} onOpen={() => setNotifOpen(true)} />
            <button type="button" className="vyra-type-body-sm" onClick={() => setMenuOpen(true)}>
              {userName}
            </button>
            <AccountMenu
              open={menuOpen}
              onClose={() => setMenuOpen(false)}
              userName={userName}
              surface={surface}
              theme={theme}
              onThemeChange={(next) => {
                setTheme(next);
                void setThemeAction(next);
              }}
              profileHref={profileHref}
              onSignOut={() => {
                setMenuOpen(false);
                void signOutAction();
              }}
            />
          </div>
        }
        rail={rail}
      >
        {actingOnBehalfClient && (
          <Banner
            scope="region"
            tone="warning"
            message={translate('studioScope.actingOnBehalf', undefined, { client: actingOnBehalfClient })}
          />
        )}
        {degraded && (
          <Banner scope="region" tone="neutral" message={translate('shell.degradedMode')} />
        )}
        <ResponsiveShellGate surface={surface} breakpoint={breakpoint} portalHref="/portal">
          <StudioDegradedProvider degraded={degraded}>{children}</StudioDegradedProvider>
        </ResponsiveShellGate>
        {(breakpoint === 'xs' || breakpoint === 'sm') && surface === 'portal' && (
          <BottomTabBar items={primaryEntryPerL1(manifest)} currentPath={pathname} />
        )}
      </AppShell>
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        surface={surface}
        manifest={manifest}
        onNavigate={(entry) => {
          setPaletteOpen(false);
          router.push(entryHref(entry));
        }}
        query={paletteQuery}
        onQueryChange={setPaletteQuery}
      />
      <NotificationPanel
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        items={[]}
        onMarkRead={() => {}}
        onMarkAllRead={() => {}}
        onOpenItem={() => {}}
        compact={breakpoint === 'xs' || breakpoint === 'sm'}
      />
    </div>
  );
}
