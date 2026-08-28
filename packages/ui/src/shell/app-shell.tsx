'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { translate } from '../i18n/strings';
import { Skeleton } from '../states/states';
import type { Surface } from './route-manifest';

/**
 * The application shell — §3.1, §18.3, §23.2 (P20.01).
 *
 * One composition for all three surfaces (AC-1): `surface` only changes the
 * label and the region contents a caller passes in, never the region
 * geometry or the landmark structure. Streaming (AC-4) and route-change
 * focus (AC-5) are the two things a static component tree cannot fake, so
 * they are implemented here rather than left to a screen to remember.
 */

export const TOPBAR_HEIGHT_PX = 56;
export const RAIL_WIDTH_EXPANDED_PX = 248;
export const RAIL_WIDTH_COLLAPSED_PX = 64;

export interface AppShellProps {
  surface: Surface;
  topbar: ReactNode;
  rail: ReactNode;
  /** `complementary` landmark — only rendered (and only then a landmark) when supplied. */
  metaRail?: ReactNode;
  /** Right drawer region. `Overlay`'s own stack already enforces "one at a time" (`P18.11` AC-2); this is just the region. */
  drawer?: ReactNode;
  /** The page's own `<h1>` text — drives AC-5 focus + announcement on change. */
  pageTitle: string;
  children: ReactNode;
}

export function AppShell({ surface, topbar, rail, metaRail, drawer, pageTitle, children }: AppShellProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [announcement, setAnnouncement] = useState('');
  const mounted = useRef(false);

  // AC-5 — a route change (a new pageTitle) moves focus to <h1> and announces
  // it. Skipped on the very first render: the shell appearing is not a route
  // change, and stealing focus on load would be its own defect.
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    headingRef.current?.focus();
    setAnnouncement(translate('shell.routeAnnounce', undefined, { title: pageTitle }));
  }, [pageTitle]);

  return (
    <div className="vyra-app-shell" data-surface={surface}>
      <a href="#vyra-shell-main" className="vyra-skip-link">
        {translate('shell.skipToContent')}
      </a>

      <header role="banner" aria-label={translate('shell.topbar')} className="vyra-shell-topbar" data-height={TOPBAR_HEIGHT_PX}>
        {topbar}
      </header>

      <nav aria-label={translate('shell.navigation')} className="vyra-shell-rail">
        {rail}
      </nav>

      {metaRail && (
        <aside aria-label={translate('shell.metaRail')} className="vyra-shell-meta-rail">
          {metaRail}
        </aside>
      )}

      <main id="vyra-shell-main" className="vyra-shell-content" data-grid="12-col">
        <h1 ref={headingRef} tabIndex={-1} className="vyra-type-heading-xl">
          {pageTitle}
        </h1>
        {children}
      </main>

      {drawer && (
        <div aria-label={translate('shell.drawerRegion')} className="vyra-shell-drawer-region">
          {drawer}
        </div>
      )}

      <div aria-live="polite" aria-atomic="true" className="vyra-shell-live-region" data-visually-hidden="true">
        {announcement}
      </div>
    </div>
  );
}

export interface ShellDataRegionProps {
  loading: boolean;
  children: ReactNode;
}

/**
 * AC-4 — each data region resolves inside its own boundary with its own
 * `P18.14` skeleton, independent of the shell's static structure (which is
 * already painted by the time `AppShell` mounts this). A screen that awaits
 * its data before rendering `AppShell` at all is the "blocking full-page
 * load" this exists to prevent.
 */
export function ShellDataRegion({ loading, children }: ShellDataRegionProps) {
  return (
    <div className="vyra-shell-data-region" data-loading={loading}>
      <Skeleton loading={loading}>{children}</Skeleton>
    </div>
  );
}

/** AC-6 — rail collapse is a per-user, per-surface client preference (`ASM-P20-03`), never server state. */
export function railCollapsedStorageKey(surface: Surface): string {
  return `vyra.rail-collapsed.${surface}`;
}

export function useRailCollapsed(surface: Surface, defaultValue = false): [boolean, (next: boolean) => void] {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      const stored = globalThis.localStorage?.getItem(railCollapsedStorageKey(surface));
      return stored === null ? defaultValue : stored === 'true';
    } catch {
      return defaultValue;
    }
  });

  const set = (next: boolean) => {
    setCollapsed(next);
    try {
      globalThis.localStorage?.setItem(railCollapsedStorageKey(surface), String(next));
    } catch {
      // A private-browsing context or a disabled storage API is not a defect —
      // the preference simply does not survive this session.
    }
  };

  return [collapsed, set];
}
