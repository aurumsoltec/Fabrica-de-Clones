'use client';

import { useState, type ReactNode } from 'react';
import { EmptyState } from '../states/states';
import { DEFAULT_LOCALE, translate, type Locale } from '../i18n/strings';
import { formatAbsolute, formatRelative, isRelative } from '../status/time';
import { Table, type Column } from '../table/table';
import { seriesColour } from './palette';
import { isGap, mergeSeriesRows, type ChartSeries, type IndicativeInfo, type NotYetCollected, type SnapshotInfo } from './series';

/**
 * The chart frame — shared anatomy for all eight chart primitives (P19.01
 * AC-6, P19.02 AC-2, AC-3, AC-4, AC-5).
 *
 * Every chart is a `role="img"` region with a generated summary, an optional
 * snapshot-age stamp, an optional `indicative` badge, and a "View as table"
 * disclosure — never fewer of these, because these are exactly the four
 * things `VYRA_PRODUCT_EXPERIENCE.md` §12.4/§12.5 makes non-negotiable.
 */

export interface SnapshotStampProps {
  snapshot: SnapshotInfo;
  now?: Date;
  locale?: Locale;
}

/** §12.4 rule 2 — "Collected {relative}", `mono-sm`, tooltip carries the absolute value + bucket. */
export function SnapshotStamp({ snapshot, now = new Date(), locale = DEFAULT_LOCALE }: SnapshotStampProps) {
  const relative = isRelative(snapshot.collectedAt, now)
    ? formatRelative(snapshot.collectedAt, locale, now)
    : formatAbsolute(snapshot.collectedAt, locale);
  const absolute = formatAbsolute(snapshot.collectedAt, locale);

  return (
    <p className="vyra-chart-snapshot vyra-type-mono-sm" data-snapshot-bucket={snapshot.bucket}>
      <time
        dateTime={snapshot.collectedAt}
        title={`${absolute} · ${snapshot.bucket}`}
      >
        {translate('chart.collectedPrefix', locale, { relative })}
      </time>
    </p>
  );
}

export interface ChartFrameProps {
  /** role="img" accessible name — a generated one-sentence description. */
  summary: string;
  snapshot?: SnapshotInfo;
  indicative?: IndicativeInfo;
  /** §12.4 rule 3 — a collection window that has not run; no refresh affordance exists (FF-16). */
  notYetCollected?: NotYetCollected;
  /** §12.5 — the keyboard-navigable table equivalent, built by the caller from the same series. */
  accessibleTable: ReactNode;
  /** The visual chart (an SVG chart component, a sparkline, a heat grid, …) — purely presentational. */
  children: ReactNode;
  /**
   * Real content that must not be a descendant of `role="img"` — the
   * keyboard-reachable tooltip triggers and the series legend. axe's
   * `nested-interactive` rule (and the ARIA `img` semantics it enforces) is
   * why the tooltip layer lives here: an image has no interactive
   * descendants, so the actual keyboard path sits next to the picture, not
   * inside it. The legend is text content, not decoration, so it belongs
   * outside the image summary for the same reason.
   */
  overlay?: ReactNode;
  kind: string;
}

export function ChartFrame({
  summary, snapshot, indicative, notYetCollected, accessibleTable, children, overlay, kind,
}: ChartFrameProps) {
  if (notYetCollected) {
    return (
      <div className="vyra-chart-frame" data-kind={kind} data-state="absent-by-design">
        <EmptyState
          kind="absent-by-design"
          title={translate('chart.absentTitle')}
          body={translate('chart.absentBody', DEFAULT_LOCALE, { nextWindow: notYetCollected.nextWindowLabel })}
        />
      </div>
    );
  }

  return (
    <div className="vyra-chart-frame" data-kind={kind} data-state="ready">
      {/* §12.5 — role=img carries the generated summary. It has no
          interactive descendants; the keyboard-reachable tooltip layer sits
          alongside it, and the table below is the real keyboard-navigable
          data equivalent. */}
      <div className="vyra-chart-plot-region">
        <div role="img" aria-label={summary} className="vyra-chart-plot">
          {children}
        </div>
        {overlay}
      </div>
      {snapshot && <SnapshotStamp snapshot={snapshot} />}
      {indicative && (
        <span
          className="vyra-chart-indicative vyra-type-label-sm"
          data-indicative="true"
          title={indicative.explanation}
        >
          {translate('chart.indicative')}
        </span>
      )}
      <details className="vyra-chart-table-disclosure">
        <summary className="vyra-type-label-md">{translate('chart.viewAsTable')}</summary>
        {accessibleTable}
      </details>
    </div>
  );
}

/**
 * §12.5 — the keyboard-navigable data-table equivalent behind "View as
 * table". Built from the same `ChartSeries` the visual chart renders, so the
 * two can never disagree, and a gap renders as a hatched cell (P19.02 AC-1)
 * rather than a blank one — a blank cell reads as "not collected yet" to a
 * screen-reader user in exactly the way a blank spreadsheet cell does not.
 */
export interface SeriesTableRow {
  readonly x: string | number;
  readonly [seriesId: string]: string | number;
}

export function buildAccessibleSeriesTable(
  series: readonly ChartSeries[],
  caption: string,
  xHeader: string,
  valueFormatter: (y: number) => string = (y) => y.toLocaleString('pt-BR'),
): ReactNode {
  const merged = mergeSeriesRows(series);

  const columns: Column<{ x: string | number; values: Readonly<Record<string, number | null>> }>[] = [
    {
      key: 'x', header: xHeader, truncation: 'none',
      render: (row) => String(row.x),
    },
    ...series.map((s): Column<{ x: string | number; values: Readonly<Record<string, number | null>> }> => ({
      key: s.id, header: s.label, truncation: 'none', numeric: true,
      render: (row) => {
        const y = row.values[s.id] ?? null;
        return y === null
          ? <span data-gap="true" className="vyra-chart-gap-cell">{translate('chart.gap')}</span>
          : valueFormatter(y);
      },
    })),
  ];

  return (
    <Table
      caption={caption}
      columns={columns}
      rows={merged.map((row) => ({ x: row.x, values: row.values }))}
      rowKey={(row) => String(row.x)}
    />
  );
}

/**
 * §12.3 — the tooltip: `e3` surface, series swatch + label + tabular value,
 * follows the point, never covers it, and — the part a native Recharts
 * `<Tooltip>` cannot do — is keyboard reachable (P19.01 AC-6).
 *
 * One real, focusable DOM element per point/category, positioned by
 * percentage rather than a measured pixel scale, so it needs no dependency on
 * chart internals and is exercisable with nothing but `Tab` and `axe`.
 */
export interface TooltipLayerProps {
  rows: ReadonlyArray<{ x: string | number; values: Readonly<Record<string, number | null>> }>;
  series: readonly ChartSeries[];
  valueFormatter?: (y: number) => string;
  orientation?: 'point' | 'bar';
}

export function ChartTooltipLayer({
  rows, series, valueFormatter = (y) => y.toLocaleString('pt-BR'), orientation = 'point',
}: TooltipLayerProps) {
  const [active, setActive] = useState<number | null>(null);
  if (rows.length === 0) return null;

  const activeRow = active !== null ? rows[active] : undefined;

  return (
    <div className="vyra-chart-tooltip-layer" data-orientation={orientation}>
      {rows.map((row, index) => (
        <button
          key={String(row.x)}
          type="button"
          className="vyra-chart-point"
          data-index={index}
          style={{ left: `${rows.length <= 1 ? 0 : (index / (rows.length - 1)) * 100}%` }}
          aria-label={`${row.x}: ${series
            .map((s) => `${s.label} ${row.values[s.id] === null ? translate('chart.gap') : valueFormatter(row.values[s.id]!)}`)
            .join(', ')}`}
          aria-expanded={active === index}
          onFocus={() => setActive(index)}
          onBlur={() => setActive(null)}
          onMouseEnter={() => setActive(index)}
          onMouseLeave={() => setActive(null)}
        />
      ))}
      {activeRow && (
        <div role="status" className="vyra-chart-tooltip" data-elevation="e3">
          <p className="vyra-type-label-sm">{activeRow.x}</p>
          {series.map((s, i) => {
            const y = activeRow.values[s.id] ?? null;
            return (
              <p key={s.id} className="vyra-chart-tooltip-row vyra-type-body-sm">
                <span
                  aria-hidden="true"
                  className="vyra-chart-swatch"
                  style={{ background: seriesColour(i) }}
                />
                <span>{s.label}</span>
                <span className="vyra-type-mono-sm" data-tabular="true">
                  {y === null ? translate('chart.gap') : valueFormatter(y)}
                </span>
              </p>
            );
          })}
        </div>
      )}
    </div>
  );
}

export { isGap };
