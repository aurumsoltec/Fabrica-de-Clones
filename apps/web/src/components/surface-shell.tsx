'use client';

import { useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import {
  AccountMenu,
  AppShell,
  NavRail,
  useRailCollapsed,
  type RouteManifestEntry,
  type Surface,
  type ThemePreference,
} from '@vyra/ui';
import { signOutAction } from '../app/actions/session-actions';

/**
 * The three route-group layouts' shared shell wrapper (P15.02).
 *
 * `AppShell`/`NavRail`/`AccountMenu` are P20's, taken as-is (P15's boundary
 * forbids reinventing shell/navigation). This is only the glue a Next.js
 * route group needs: resolving the current path from the router, holding the
 * client-only rail-collapse/theme preferences (`ASM-P20-03`), and wiring
 * sign-out to a real server action rather than a client-side redirect.
 *
 * `manifest` arrives already filtered to the caller's session role — this
 * component performs no authorization decision of its own (C-14).
 */
export interface SurfaceShellProps {
  surface: Surface;
  manifest: readonly RouteManifestEntry[];
  /** Overrides the manifest-derived title — an object detail screen names the object, not its L1 section. */
  pageTitleOverride?: string;
  userName: string;
  profileHref: string;
  children: ReactNode;
}

/** AC-5's `<h1>` needs the *current page's* title; a layout only knows the manifest, so this derives it from whichever entry's path prefixes the current route. */
function derivePageTitle(manifest: readonly RouteManifestEntry[], pathname: string, surface: Surface): string {
  const exact = manifest.find((e) => e.path === pathname);
  if (exact) return exact.label;
  const prefixMatch = manifest.find((e) => pathname.startsWith(e.path.replace(/:[^/]+$/, '')));
  return prefixMatch?.label ?? surface;
}

export function SurfaceShell({ surface, manifest, pageTitleOverride, userName, profileHref, children }: SurfaceShellProps) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useRailCollapsed(surface);
  const [menuOpen, setMenuOpen] = useState(false);
  const [theme, setTheme] = useState<ThemePreference>('dark');
  const pageTitle = pageTitleOverride ?? derivePageTitle(manifest, pathname, surface);

  return (
    <AppShell
      surface={surface}
      pageTitle={pageTitle}
      topbar={
        <div className="vyra-shell-topbar-row">
          <button type="button" className="vyra-type-label-md" onClick={() => setCollapsed(!collapsed)}>
            {surface === 'portal' ? 'VYRA' : `VYRA ${surface}`}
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
            onThemeChange={setTheme}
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
  );
}
