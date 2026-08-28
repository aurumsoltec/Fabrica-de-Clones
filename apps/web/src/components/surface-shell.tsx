'use client';

import { useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import {
  AccountMenu,
  AppShell,
  NavRail,
  useRailCollapsed,
  translate,
  type RouteManifestEntry,
  type Surface,
  type ThemePreference,
} from '@vyra/ui';
import { signOutAction, setThemeAction } from '../app/actions/session-actions';

/**
 * The three route-group layouts' shared shell wrapper (P15.02).
 *
 * `AppShell`/`NavRail`/`AccountMenu` are P20's, taken as-is (P15's boundary
 * forbids reinventing shell/navigation). This is only the glue a Next.js
 * route group needs: resolving the current path from the router, holding the
 * client-only rail-collapse preference (`ASM-P20-03`), wiring theme change to
 * the real server action (`layout.tsx` re-reads the cookie server-side on
 * the action's automatic revalidation — no client-side theme script), and
 * wiring sign-out to a real server action rather than a client-side redirect.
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
  children: ReactNode;
}

/** AC-5's `<h1>` needs the *current page's* title; a layout only knows the manifest, so this derives it from whichever entry's path prefixes the current route. */
function derivePageTitle(manifest: readonly RouteManifestEntry[], pathname: string, surface: Surface): string {
  const exact = manifest.find((e) => e.path === pathname);
  if (exact) return exact.label;
  const prefixMatch = manifest.find((e) => pathname.startsWith(e.path.replace(/:[^/]+$/, '')));
  return prefixMatch?.label ?? surface;
}

export function SurfaceShell({
  surface,
  manifest,
  pageTitleOverride,
  userName,
  profileHref,
  initialTheme,
  children,
}: SurfaceShellProps) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useRailCollapsed(surface);
  const [menuOpen, setMenuOpen] = useState(false);
  const [theme, setTheme] = useState<ThemePreference>(initialTheme ?? 'system');
  const pageTitle = pageTitleOverride ?? derivePageTitle(manifest, pathname, surface);
  const wordmark = surface === 'portal' ? translate('shell.wordmark') : translate('shell.wordmarkSurface', undefined, { surface });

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
        rail={<NavRail manifest={manifest} currentPath={pathname} collapsed={collapsed} />}
      >
        {children}
      </AppShell>
    </div>
  );
}
