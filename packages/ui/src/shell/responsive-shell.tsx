'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Overlay } from '../overlays/overlay';
import { translate } from '../i18n/strings';
import { BREAKPOINTS, TOUCH_TARGET_COARSE_MIN_PX } from '../tokens/scales';
import { NavRail, type NavRailProps } from './nav-rail';
import type { RouteManifestEntry, Surface } from './route-manifest';

/**
 * The responsive shell — §22.1, §22.2, §22.4 (P20.06).
 *
 * Driven by an explicit `breakpoint` value rather than a media query inside
 * each component: §4.6's "no component branches on the theme" rule has the
 * same reasoning here — a layout decision belongs to whatever resolves the
 * breakpoint once (`useShellBreakpoint`), not to five components each
 * guessing independently.
 */

export type ShellBreakpoint = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

/** §22.2 — pixel width to the rail/topbar/drawer adaptation it selects. */
export function classifyBreakpoint(widthPx: number): ShellBreakpoint {
  if (widthPx >= BREAKPOINTS.xl) return 'xl';
  if (widthPx >= BREAKPOINTS.lg) return 'lg';
  if (widthPx >= BREAKPOINTS.md) return 'md';
  if (widthPx >= BREAKPOINTS.sm) return 'sm';
  return 'xs';
}

/**
 * Subscribes to `window.resize` and classifies the current width. The
 * subscription lives here — every shell adaptation needs the same value —
 * rather than in each caller; classifying a given width is
 * `classifyBreakpoint`, kept separate and pure for testing.
 */
export function useShellBreakpoint(): ShellBreakpoint {
  const [width, setWidth] = useState(() => (typeof window === 'undefined' ? BREAKPOINTS.xl : window.innerWidth));

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handler = () => setWidth(window.innerWidth);
    window.addEventListener('resize', handler);
    return () => window.removeEventListener('resize', handler);
  }, []);

  return classifyBreakpoint(width);
}

// ── AC-1 — the four rail adaptations ────────────────────────────────────────

export interface AdaptiveRailProps extends NavRailProps {
  breakpoint: ShellBreakpoint;
}

/**
 * `xl`: expanded (248px). `lg`: 64px icon rail, expands on hover **and
 * focus**. `md` and below: off-canvas, opened from a menu button — see
 * `OffCanvasRail`, used by the caller instead of this component at that
 * breakpoint.
 */
export function AdaptiveRail({ breakpoint, ...railProps }: AdaptiveRailProps) {
  const [hoverExpanded, setHoverExpanded] = useState(false);

  if (breakpoint === 'xl') return <NavRail {...railProps} collapsed={false} />;

  // `lg` — collapsed by default, expands on hover or focus (AC-1, EX-P20-15).
  return (
    <div
      className="vyra-adaptive-rail-lg"
      onMouseEnter={() => setHoverExpanded(true)}
      onMouseLeave={() => setHoverExpanded(false)}
      onFocus={() => setHoverExpanded(true)}
      onBlur={() => setHoverExpanded(false)}
    >
      <NavRail {...railProps} collapsed={!hoverExpanded} />
    </div>
  );
}

export interface OffCanvasRailProps extends NavRailProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** `md` — off-canvas rail opened from a menu button; reuses the Overlay drawer's own focus trap and return. */
export function OffCanvasRail({ open, onOpenChange, ...railProps }: OffCanvasRailProps) {
  return (
    <>
      <button type="button" onClick={() => onOpenChange(true)} aria-label={translate('responsive.openMenu')}
        data-min-touch={TOUCH_TARGET_COARSE_MIN_PX}>
        ☰
      </button>
      <Overlay kind="drawer" open={open} onClose={() => onOpenChange(false)} title={translate('responsive.openMenu')} size="sm">
        <NavRail {...railProps} collapsed={false} />
      </Overlay>
    </>
  );
}

// ── < md — bottom tab bar, at most 5 labelled items ─────────────────────────

export const BOTTOM_TAB_BAR_MAX_ITEMS = 5;

export class TooManyBottomTabsError extends Error {
  constructor(count: number) {
    super(`§22.2: the bottom tab bar holds at most ${BOTTOM_TAB_BAR_MAX_ITEMS} items; got ${count}.`);
    this.name = 'TooManyBottomTabsError';
  }
}

export interface BottomTabBarProps {
  items: readonly RouteManifestEntry[];
  currentPath: string;
  onNavigate?: (entry: RouteManifestEntry) => void;
}

/** `< md` — labels are always visible (never icon-only), per AC-1. */
export function BottomTabBar({ items, currentPath, onNavigate }: BottomTabBarProps) {
  if (items.length > BOTTOM_TAB_BAR_MAX_ITEMS) throw new TooManyBottomTabsError(items.length);

  return (
    <nav aria-label={translate('responsive.bottomTabBar')} className="vyra-bottom-tab-bar">
      {items.map((entry) => (
        <a
          key={entry.id} href={entry.path}
          aria-current={entry.path === currentPath ? 'page' : undefined}
          data-min-touch={TOUCH_TARGET_COARSE_MIN_PX}
          onClick={onNavigate ? (event) => { event.preventDefault(); onNavigate(entry); } : undefined}
        >
          <span className="vyra-type-label-sm">{entry.label}</span>
        </a>
      ))}
    </nav>
  );
}

// ── AC-3 — Studio/Control designed refusal below `md` ───────────────────────

export interface DesignedRefusalProps {
  portalHref: string;
}

export function DesignedRefusal({ portalHref }: DesignedRefusalProps) {
  return (
    <div className="vyra-designed-refusal" data-state="refusal">
      <h2 className="vyra-type-heading-md">{translate('responsive.refusalTitle')}</h2>
      <p className="vyra-type-body-md">{translate('responsive.refusalBody')}</p>
      <a href={portalHref}>{translate('responsive.refusalLink')}</a>
    </div>
  );
}

export interface ResponsiveShellGateProps {
  surface: Surface;
  breakpoint: ShellBreakpoint;
  portalHref: string;
  children: ReactNode;
}

/**
 * AC-2/AC-3 — the Portal commitment holds at every breakpoint (`xs`
 * upward); Studio and Control render `DesignedRefusal` instead of their
 * children below `md`. A state, not a broken layout — and it composes with
 * the shell like any other screen (AC-3's "covered by the conformance
 * harness like any other screen" is satisfied by `DesignedRefusal` itself
 * being an ordinary, independently tested primitive).
 */
export function ResponsiveShellGate({ surface, breakpoint, portalHref, children }: ResponsiveShellGateProps) {
  const refuses = surface !== 'portal' && (breakpoint === 'xs' || breakpoint === 'sm');
  if (refuses) return <DesignedRefusal portalHref={portalHref} />;
  return <>{children}</>;
}
