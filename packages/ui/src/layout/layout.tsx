import type { ReactNode } from 'react';
import { BREAKPOINTS, GRID, STANDARD_LAYOUTS, type StandardLayout } from '../tokens/scales';

/**
 * Grid and the seven standard layouts — §8 (P18.04).
 *
 * §8.3 names seven layouts. Making them components rather than conventions is
 * what stops an eighth appearing: a screen picks one, and if none fits, that is
 * a conversation rather than a quiet new pattern.
 */

export interface GridProps {
  /** Columns to span at ≥ lg. Below lg the grid collapses to one column. */
  children?: ReactNode;
  className?: string;
}

/**
 * §8.2 — 12 columns, 24px gutter at ≥ lg and 16px below, 1440px content max,
 * left-aligned.
 *
 * Gutters come from the token scale, and the breakpoint comes from
 * `BREAKPOINTS`, so no component re-spells a media query (AC-2).
 */
export function Grid({ children, className }: GridProps) {
  return (
    <div
      className={['vyra-grid', className].filter(Boolean).join(' ')}
      data-columns={GRID.columns}
      data-gutter-lg={GRID.gutterAtLg}
      data-gutter-base={GRID.gutterBelowLg}
      data-content-max={GRID.contentMax}
      data-align="left"
    >
      {children}
    </div>
  );
}

export interface ReadingColumnProps {
  children?: ReactNode;
}

/** §8.2 — the 760px reading column, for long-form text such as a script. */
export function ReadingColumn({ children }: ReadingColumnProps) {
  return (
    <div className="vyra-reading-column" data-reading-max={GRID.readingColumnMax}>
      {children}
    </div>
  );
}

export interface LayoutProps {
  children?: ReactNode;
  /** Region slots differ per layout; unused slots simply render nothing. */
  header?: ReactNode;
  aside?: ReactNode;
  footer?: ReactNode;
}

/**
 * §8.4 layout invariants, asserted by the responsive tests:
 *
 *  - no page body scrolls horizontally at any breakpoint;
 *  - a wide region scrolls **inside its own container**, with a visible edge
 *    affordance, rather than pushing the page sideways.
 */
function LayoutShell({
  layout, children, header, aside, footer,
}: LayoutProps & { layout: StandardLayout }) {
  return (
    <div
      className={`vyra-layout vyra-layout-${layout.toLowerCase()}`}
      data-layout={layout}
      // §8.4 — the page body never scrolls horizontally.
      data-overflow-x="hidden"
    >
      {header !== undefined && <header className="vyra-layout-header">{header}</header>}
      {aside !== undefined && <aside className="vyra-layout-aside">{aside}</aside>}
      <main className="vyra-layout-main">{children}</main>
      {footer !== undefined && <footer className="vyra-layout-footer">{footer}</footer>}
    </div>
  );
}

/** §8.3 — the seven standard layouts. */
export const LDashboard = (p: LayoutProps) => <LayoutShell {...p} layout="L-dashboard" />;
export const LCollection = (p: LayoutProps) => <LayoutShell {...p} layout="L-collection" />;
export const LObject = (p: LayoutProps) => <LayoutShell {...p} layout="L-object" />;
export const LWorkspace = (p: LayoutProps) => <LayoutShell {...p} layout="L-workspace" />;
export const LFocus = (p: LayoutProps) => <LayoutShell {...p} layout="L-focus" />;
export const LBoard = (p: LayoutProps) => <LayoutShell {...p} layout="L-board" />;
export const LCalendar = (p: LayoutProps) => <LayoutShell {...p} layout="L-calendar" />;

export const LAYOUT_COMPONENTS = {
  'L-dashboard': LDashboard,
  'L-collection': LCollection,
  'L-object': LObject,
  'L-workspace': LWorkspace,
  'L-focus': LFocus,
  'L-board': LBoard,
  'L-calendar': LCalendar,
} as const;

export interface ScrollRegionProps {
  children?: ReactNode;
  label: string;
}

/**
 * §8.4 — a wide region scrolls inside its own container.
 *
 * `tabindex=0` is deliberate: a scrollable region that a keyboard user cannot
 * focus is a region they cannot scroll (WCAG 2.1.1).
 */
export function ScrollRegion({ children, label }: ScrollRegionProps) {
  return (
    <div
      className="vyra-scroll-region"
      role="region"
      aria-label={label}
      tabIndex={0}
      data-scroll="x"
      data-edge-affordance="true"
    >
      {children}
    </div>
  );
}

/** Density is a root-level data attribute, never a component branch (AC-4). */
export interface DensityProviderProps {
  mode: 'comfortable' | 'compact';
  children?: ReactNode;
}

export function DensityProvider({ mode, children }: DensityProviderProps) {
  return (
    <div className="vyra-density" data-density={mode}>
      {children}
    </div>
  );
}

export { BREAKPOINTS, GRID, STANDARD_LAYOUTS };
