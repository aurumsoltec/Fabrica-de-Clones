/**
 * Chart series data model — the gap/truth contract (P19.02 AC-1, AC-2, AC-3, AC-4).
 *
 * `performance.md` §5 and `P14.05` make partial collection a first-class
 * outcome. The type here is what makes "a gap is a gap" enforceable: `null`
 * is the only spelling of "no data collected", `0` is the only spelling of
 * "a measured zero", and nothing else compiles.
 */

/** A single point. `null` is a gap; a measured zero is `0`. Never `undefined`. */
export interface SeriesPoint {
  readonly x: string | number;
  readonly y: number | null;
}

export interface ChartSeries {
  readonly id: string;
  readonly label: string;
  readonly points: readonly SeriesPoint[];
}

/**
 * §12.4 rule 2 / FF-16 — every chart fed by `performance_snapshot` data must
 * say how old the data is, because the read path never calls a provider and
 * no refresh exists.
 */
export interface SnapshotInfo {
  /** ISO 8601 collection timestamp. */
  readonly collectedAt: string;
  /** The collection bucket, e.g. `hourly`, `daily`. */
  readonly bucket: string;
}

/**
 * §12.4 rule 3 — a cross-platform aggregate is labelled `indicative` because
 * platform metric definitions differ (`ASM-PF01`).
 */
export interface IndicativeInfo {
  readonly indicative: true;
  readonly explanation: string;
}

/**
 * §12.4 rule 3 alt — a collection window that has not run yet. Renders the
 * `absent-by-design` empty state inside the chart frame (no refresh
 * affordance exists to offer instead — FF-16).
 */
export interface NotYetCollected {
  readonly collected: false;
  readonly nextWindowLabel: string;
}

/**
 * A raw point coming from an API boundary is allowed to be `undefined`
 * (JSON `null` vs a missing key are easy to confuse upstream); this rejects
 * that ambiguity at the wrapper boundary rather than silently coercing it to
 * a gap or a zero. AC-1: "the series API ... rejects a coerced value."
 */
export function assertNoCoercedGap(points: readonly SeriesPoint[], seriesId: string): void {
  for (const point of points) {
    // `in` guards against a point object missing the key entirely (JSON.parse
    // of `{}` rather than `{ y: null }`), the shape most likely to slip past a
    // type check at a real API boundary.
    if (!('y' in point) || (point.y as unknown) === undefined) {
      throw new Error(
        `P19.02 AC-1: series "${seriesId}" has a point with no explicit "y". ` +
          `A gap must be spelled "null", not "undefined" or omitted — an implicit ` +
          `value is exactly the coercion this API refuses to accept.`,
      );
    }
    if (typeof point.y === 'number' && !Number.isFinite(point.y)) {
      throw new Error(
        `P19.02 AC-1: series "${seriesId}" has a non-finite "y" (${String(point.y)}). ` +
          `NaN/Infinity are not a gap (use null) and not a measured value.`,
      );
    }
  }
}

export const isGap = (point: SeriesPoint): boolean => point.y === null;

/** Merge N series sharing an x-axis into one row per distinct x, sorted. */
export interface MergedRow {
  readonly x: string | number;
  readonly values: Readonly<Record<string, number | null>>;
}

export function mergeSeriesRows(series: readonly ChartSeries[]): MergedRow[] {
  const xs = new Map<string | number, Record<string, number | null>>();
  for (const s of series) {
    for (const point of s.points) {
      const row = xs.get(point.x) ?? {};
      row[s.id] = point.y;
      xs.set(point.x, row);
    }
  }
  return [...xs.entries()]
    .sort((a, b) => (a[0] > b[0] ? 1 : a[0] < b[0] ? -1 : 0))
    .map(([x, values]) => ({ x, values }));
}
