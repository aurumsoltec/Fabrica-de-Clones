/**
 * Row virtualisation — §14.4 (P19.04 AC-1, AC-2, AC-3).
 *
 * Deliberately not `@tanstack/react-virtual`: ADR-0035 sanctions **TanStack
 * Table**, and `NG5` ("no sixth library") reads a second, separately-versioned
 * TanStack package as a new dependency, not a free extension of the first.
 * Fixed-row-height windowing is arithmetic, not a library problem, so it is
 * pure and unit-testable without a DOM.
 */

export const DEFAULT_VIRTUALISATION_THRESHOLD = 200;

export interface VirtualRange {
  /** First rendered row index (inclusive), within the full row set. */
  readonly startIndex: number;
  /** Last rendered row index (inclusive), within the full row set. -1 when empty. */
  readonly endIndex: number;
  readonly paddingTopPx: number;
  readonly paddingBottomPx: number;
}

/**
 * The rendered window for a given scroll position.
 *
 * `overscan` rows render outside the viewport on each side so a keyboard
 * user moving one row past the edge does not see a blank frame before the
 * next render commits.
 */
export function computeVirtualRange(
  rowCount: number, rowHeightPx: number, scrollTopPx: number, viewportHeightPx: number, overscan = 6,
): VirtualRange {
  if (rowCount === 0 || rowHeightPx <= 0) {
    return { startIndex: 0, endIndex: -1, paddingTopPx: 0, paddingBottomPx: 0 };
  }
  const firstVisible = Math.floor(scrollTopPx / rowHeightPx);
  const visibleCount = Math.ceil(viewportHeightPx / rowHeightPx) + 1;
  const startIndex = Math.max(0, firstVisible - overscan);
  const endIndex = Math.min(rowCount - 1, firstVisible + visibleCount + overscan);
  return {
    startIndex,
    endIndex,
    paddingTopPx: startIndex * rowHeightPx,
    paddingBottomPx: (rowCount - 1 - endIndex) * rowHeightPx,
  };
}

/**
 * The scroll position that brings `index` into view, changing scrollTop as
 * little as possible (scroll-into-view semantics, not scroll-to-centre) —
 * AC-3: "that row is rendered before focus moves."
 */
export function scrollTopToReveal(
  index: number, rowHeightPx: number, viewportHeightPx: number, currentScrollTopPx: number,
): number {
  const rowTop = index * rowHeightPx;
  const rowBottom = rowTop + rowHeightPx;
  if (rowTop < currentScrollTopPx) return rowTop;
  if (rowBottom > currentScrollTopPx + viewportHeightPx) return rowBottom - viewportHeightPx;
  return currentScrollTopPx;
}

export const GRID_NAVIGATION_KEYS = ['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp'] as const;
export type GridNavigationKey = (typeof GRID_NAVIGATION_KEYS)[number];

/**
 * §14.4 — `↑ ↓ Home End PageUp PageDown` across the full row set, not the
 * rendered window. `pageSize` is expressed in rows so `PageDown` moves by a
 * viewport's worth regardless of row height.
 */
export function keyboardTargetIndex(
  key: string, currentIndex: number, rowCount: number, pageSize: number,
): number | undefined {
  if (rowCount === 0) return undefined;
  const clamp = (n: number) => Math.max(0, Math.min(rowCount - 1, n));
  switch (key as GridNavigationKey) {
    case 'ArrowDown': return clamp(currentIndex + 1);
    case 'ArrowUp': return clamp(currentIndex - 1);
    case 'Home': return 0;
    case 'End': return rowCount - 1;
    case 'PageDown': return clamp(currentIndex + Math.max(1, pageSize));
    case 'PageUp': return clamp(currentIndex - Math.max(1, pageSize));
    default: return undefined;
  }
}
