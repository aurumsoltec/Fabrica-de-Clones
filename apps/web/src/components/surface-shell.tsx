'use client';

import { useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import {
  AccountMenu,
  AdaptiveRail,
  AppShell,
  BottomTabBar,
  OffCanvasRail,
  ResponsiveShellGate,
  useRailCollapsed,
  useShellBreakpoint,
  translate,
  type RouteManifestEntry,
  type Surface,
  type ThemePreference,
} from '@vyra/ui';
import { signOutAction, setThemeAction } from '../app/actions/session-actions';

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
 */
const SURFACE_DENSITY: Record<Surface, 'comfortable' | 'compact'> = {
  portal: 'comfortable',
  studio: 'compact',
  control: 'compact',
};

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
  children: ReactNode;
}

/** AC-5's `<h1>` needs the *current page's* title; a layout only knows the manifest, so this derives it from whichever entry's path prefixes the current route. */
function derivePageTitle(manifest: readonly RouteManifestEntry[], pathname: string, surface: Surface): string {
  const exact = manifest.find((e) => e.path === pathname);
  if (exact) return exact.label;
  const prefixMatch = manifest.find((e) => pathname.startsWith(e.path.replace(/:[^/]+$/, '')));
  return prefixMatch?.label ?? surface;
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

export function SurfaceShell({
  surface,
  manifest,
  pageTitleOverride,
  userName,
  profileHref,
  initialTheme,
  portalExtras,
  children,
}: SurfaceShellProps) {
  const pathname = usePathname();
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
  const breakpoint = useShellBreakpoint();
  const pageTitle = pageTitleOverride ?? derivePageTitle(manifest, pathname, surface);
  const wordmark = surface === 'portal' ? translate('shell.wordmark') : translate('shell.wordmarkSurface', undefined, { surface });

  const rail =
    breakpoint === 'xs' || breakpoint === 'sm' ? null // §22.2 — bottom tab bar replaces the rail entirely below `md`.
    : breakpoint === 'md'
      ? <OffCanvasRail manifest={manifest} currentPath={pathname} collapsed={false} open={railOpen} onOpenChange={setRailOpen} />
      : <AdaptiveRail manifest={manifest} currentPath={pathname} collapsed={collapsed} breakpoint={breakpoint} />;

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
        <ResponsiveShellGate surface={surface} breakpoint={breakpoint} portalHref="/portal">
          {children}
        </ResponsiveShellGate>
        {(breakpoint === 'xs' || breakpoint === 'sm') && surface === 'portal' && (
          <BottomTabBar items={primaryEntryPerL1(manifest)} currentPath={pathname} />
        )}
      </AppShell>
    </div>
  );
}
