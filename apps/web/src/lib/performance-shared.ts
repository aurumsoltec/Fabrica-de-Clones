/**
 * P21.08 — pure computation, no `server-only` marker: `performance-view.tsx`
 * (a client component) needs these directly. `window` (`performance
 * QuerySchema`) is a loosely-typed string with no documented accepted-value
 * set, and the route returns raw entries, not a server-resolved "current vs
 * previous period" pair — so period filtering and the AC-1
 * delta-against-the-previous-equal-period are both computed here from each
 * entry's real `capturedAt`, rather than guessing an opaque `window`
 * string's semantics.
 */

export interface PerformanceEntryRow {
  id: string;
  publicationId: string;
  platform: string;
  capturedAt: string;
  capturedBucket: string;
  views: number | null;
  engagement: number | null;
}

export const PERIOD_DAYS = [7, 30, 90] as const;
export type PeriodDays = (typeof PERIOD_DAYS)[number];

export interface PeriodWindow {
  readonly entries: PerformanceEntryRow[];
  readonly previousEntries: PerformanceEntryRow[];
}

export function splitByPeriod(all: readonly PerformanceEntryRow[], days: PeriodDays, now = new Date()): PeriodWindow {
  const periodMs = days * 24 * 60 * 60 * 1000;
  const currentStart = now.getTime() - periodMs;
  const previousStart = currentStart - periodMs;
  const entries = all.filter((e) => new Date(e.capturedAt).getTime() >= currentStart);
  const previousEntries = all.filter((e) => {
    const t = new Date(e.capturedAt).getTime();
    return t >= previousStart && t < currentStart;
  });
  return { entries, previousEntries };
}

export interface Kpis {
  readonly publishedItems: number;
  readonly totalViews: number;
  readonly totalEngagements: number;
  readonly engagementRate: number;
}

function sumViews(entries: readonly PerformanceEntryRow[]): number {
  return entries.reduce((sum, e) => sum + (e.views ?? 0), 0);
}
function sumEngagement(entries: readonly PerformanceEntryRow[]): number {
  return entries.reduce((sum, e) => sum + (e.engagement ?? 0), 0);
}

export function computeKpis(entries: readonly PerformanceEntryRow[]): Kpis {
  const publishedItems = new Set(entries.map((e) => e.publicationId)).size;
  const totalViews = sumViews(entries);
  const totalEngagements = sumEngagement(entries);
  return {
    publishedItems,
    totalViews,
    totalEngagements,
    engagementRate: totalViews > 0 ? totalEngagements / totalViews : 0,
  };
}

/** `null` when the previous period has no data at all — a delta against zero data is not meaningful, never rendered as -100%/+Infinity. */
export function deltaPercent(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return ((current - previous) / previous) * 100;
}
