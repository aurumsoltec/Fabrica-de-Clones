'use client';

import type { Key } from 'react';
import {
  Area, AreaChart as RAreaChart, Bar, BarChart as RBarChart, CartesianGrid,
  Line, LineChart as RLineChart, ReferenceLine, XAxis, YAxis,
} from 'recharts';
import { SEMANTIC_CSS_VARS } from '../tokens/css';
import { TYPE_ROLES } from '../tokens/scales';
import { translate } from '../i18n/strings';
import { ChartFrame, ChartTooltipLayer, buildAccessibleSeriesTable } from './chart-frame';
import { AREA_GRADIENT_STOPS, seriesColour, seriesDash, seriesMarker, type MarkerShape } from './palette';
import { VIZ_SEQUENTIAL } from '../tokens/viz';
import {
  assertNoCoercedGap, mergeSeriesRows,
  type ChartSeries, type IndicativeInfo, type NotYetCollected, type SnapshotInfo,
} from './series';

/**
 * The eight chart primitives — §12.2 (P19.01 AC-1, AC-3, AC-4).
 *
 * There is deliberately no ninth "kind" prop that could select pie, donut,
 * radar, 3D, a dual-axis chart or a stacked area: AC-3 is satisfied by these
 * being the entire exported API, not by a runtime guard. Recharts' own
 * pie/radar/funnel/scatter exports are never imported here, so they are
 * unreachable from anything that imports `@vyra/ui`.
 */

const TICK_SIZE = parseInt(TYPE_ROLES['mono-sm'].size, 10);
const TICK_STYLE = { fill: SEMANTIC_CSS_VARS['text-tertiary'], fontSize: TICK_SIZE } as const;
const GRID_STROKE = SEMANTIC_CSS_VARS['border-subtle'];
const MAX_Y_TICKS = 6;

export interface ChartCommonProps {
  width?: number;
  height?: number;
  snapshot?: SnapshotInfo;
  indicative?: IndicativeInfo;
  notYetCollected?: NotYetCollected;
  /** Overrides the auto-generated role="img" summary. */
  summary?: string;
  valueFormatter?: (y: number) => string;
}

const defaultFormatter = (y: number) => y.toLocaleString('pt-BR');

/** §12.5 / AC-6 — the marker half of "distinguishable by more than colour". */
function MarkerDot(
  { cx, cy, marker, colour }: { cx?: number; cy?: number; marker: MarkerShape; colour: string },
) {
  if (cx === undefined || cy === undefined) return null;
  const size = 3;
  if (marker === 'circle') return <circle cx={cx} cy={cy} r={size} fill={colour} />;
  if (marker === 'square') return <rect x={cx - size} y={cy - size} width={size * 2} height={size * 2} fill={colour} />;
  if (marker === 'triangle') {
    return <polygon points={`${cx},${cy - size} ${cx - size},${cy + size} ${cx + size},${cy + size}`} fill={colour} />;
  }
  return <polygon points={`${cx},${cy - size} ${cx + size},${cy} ${cx},${cy + size} ${cx - size},${cy}`} fill={colour} />;
}

function autoSummary(kind: string, series: readonly ChartSeries[]): string {
  const pointCount = series.reduce((n, s) => n + s.points.length, 0);
  return `${kind}: ${series.map((s) => s.label).join(', ')} (${pointCount} pontos)`;
}

// ── 1. Line (single series) ─────────────────────────────────────────────────

export interface LineChartProps extends ChartCommonProps {
  series: ChartSeries;
  xLabel?: string;
}

export function LineChart({
  series, width = 560, height = 280, snapshot, indicative, notYetCollected,
  summary, valueFormatter = defaultFormatter, xLabel = 'x',
}: LineChartProps) {
  assertNoCoercedGap(series.points, series.id);
  const data = series.points.map((p) => ({ x: p.x, y: p.y }));
  const rows = mergeSeriesRows([series]);

  return (
    <ChartFrame
      kind="line"
      summary={summary ?? autoSummary('Linha', [series])}
      snapshot={snapshot} indicative={indicative} notYetCollected={notYetCollected}
      accessibleTable={buildAccessibleSeriesTable([series], series.label, xLabel, valueFormatter)}
      overlay={<ChartTooltipLayer rows={rows} series={[series]} valueFormatter={valueFormatter} />}
    >
      <RLineChart width={width} height={height} data={data} accessibilityLayer={false}>
        <CartesianGrid horizontal vertical={false} stroke={GRID_STROKE} />
        <XAxis dataKey="x" tick={TICK_STYLE} tickLine={false} axisLine={false} />
        <YAxis tick={TICK_STYLE} tickLine={false} axisLine={false} tickCount={MAX_Y_TICKS} width={40} />
        <Line
          dataKey="y" stroke={seriesColour(0)} strokeWidth={2} dot={false}
          connectNulls={false} isAnimationActive={false}
        />
      </RLineChart>
    </ChartFrame>
  );
}

// ── 2. Multi-line (2-5 series) ──────────────────────────────────────────────

export interface MultiLineChartProps extends ChartCommonProps {
  series: readonly ChartSeries[];
  xLabel?: string;
}

/** §12.3 — inline end-labels at <= 3 series, a wrapping legend chip row at >= 4. */
export function MultiLineChart({
  series, width = 640, height = 320, snapshot, indicative, notYetCollected,
  summary, valueFormatter = defaultFormatter, xLabel = 'x',
}: MultiLineChartProps) {
  for (const s of series) assertNoCoercedGap(s.points, s.id);
  const rows = mergeSeriesRows(series);
  const data = rows.map((row) => ({ x: row.x, ...row.values }));
  const showLegend = series.length >= 4;

  return (
    <ChartFrame
      kind="multi-line"
      summary={summary ?? autoSummary('Multi-linha', series)}
      snapshot={snapshot} indicative={indicative} notYetCollected={notYetCollected}
      accessibleTable={buildAccessibleSeriesTable(series, series.map((s) => s.label).join(' / '), xLabel, valueFormatter)}
      overlay={(
        <>
          {showLegend && (
            <ul className="vyra-chart-legend" aria-label={translate('chart.legend')}>
              {series.map((s, i) => (
                <li key={s.id} className="vyra-chart-legend-item vyra-type-label-sm">
                  <span aria-hidden="true" className="vyra-chart-swatch" style={{ background: seriesColour(i) }} />
                  {s.label}
                </li>
              ))}
            </ul>
          )}
          <ChartTooltipLayer rows={rows} series={series} valueFormatter={valueFormatter} />
        </>
      )}
    >
      <RLineChart width={width} height={height} data={data} accessibilityLayer={false}>
        <CartesianGrid horizontal vertical={false} stroke={GRID_STROKE} />
        <XAxis dataKey="x" tick={TICK_STYLE} tickLine={false} axisLine={false} />
        <YAxis tick={TICK_STYLE} tickLine={false} axisLine={false} tickCount={MAX_Y_TICKS} width={40} />
        {series.map((s, i) => (
          <Line
            key={s.id} dataKey={s.id} name={s.label} stroke={seriesColour(i)} strokeWidth={2}
            // AC-6 — at >= 3 series, dash pattern and marker shape carry the
            // distinction too, never colour alone.
            strokeDasharray={series.length >= 3 ? seriesDash(i) || undefined : undefined}
            dot={series.length >= 3
              ? (dotProps: { cx?: number; cy?: number; key?: Key | null }) => (
                  <MarkerDot key={dotProps.key ?? undefined} cx={dotProps.cx} cy={dotProps.cy} marker={seriesMarker(i)} colour={seriesColour(i)} />
                )
              : false}
            connectNulls={false} isAnimationActive={false}
          />
        ))}
      </RLineChart>
    </ChartFrame>
  );
}

// ── 3. Area (single series, gradient fill) ──────────────────────────────────

export function AreaChart({
  series, width = 560, height = 280, snapshot, indicative, notYetCollected,
  summary, valueFormatter = defaultFormatter, xLabel = 'x',
}: LineChartProps) {
  assertNoCoercedGap(series.points, series.id);
  const data = series.points.map((p) => ({ x: p.x, y: p.y }));
  const rows = mergeSeriesRows([series]);
  const gradientId = `vyra-area-gradient-${series.id}`;

  return (
    <ChartFrame
      kind="area"
      summary={summary ?? autoSummary('Área', [series])}
      snapshot={snapshot} indicative={indicative} notYetCollected={notYetCollected}
      accessibleTable={buildAccessibleSeriesTable([series], series.label, xLabel, valueFormatter)}
      overlay={<ChartTooltipLayer rows={rows} series={[series]} valueFormatter={valueFormatter} />}
    >
      <RAreaChart width={width} height={height} data={data} accessibilityLayer={false}>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            {AREA_GRADIENT_STOPS.map((stop) => (
              <stop key={stop.offset} offset={stop.offset} stopColor={stop.colour} stopOpacity={stop.opacity} />
            ))}
          </linearGradient>
        </defs>
        <CartesianGrid horizontal vertical={false} stroke={GRID_STROKE} />
        <XAxis dataKey="x" tick={TICK_STYLE} tickLine={false} axisLine={false} />
        <YAxis tick={TICK_STYLE} tickLine={false} axisLine={false} tickCount={MAX_Y_TICKS} width={40} />
        <Area
          dataKey="y" stroke={seriesColour(0)} strokeWidth={2} fill={`url(#${gradientId})`}
          connectNulls={false} isAnimationActive={false}
        />
      </RAreaChart>
    </ChartFrame>
  );
}

// ── 4. Horizontal bar (sorted descending) ───────────────────────────────────

export interface BarChartProps extends ChartCommonProps {
  series: ChartSeries;
  categoryLabel?: string;
}

export function BarChart({
  series, width = 560, height = 280, snapshot, indicative, notYetCollected,
  summary, valueFormatter = defaultFormatter, categoryLabel = 'categoria',
}: BarChartProps) {
  assertNoCoercedGap(series.points, series.id);
  // §12.2 — sorted descending, always. Gaps sort last: a missing bucket is
  // not "smaller than zero".
  const sorted = [...series.points].sort((a, b) => {
    if (a.y === null) return 1;
    if (b.y === null) return -1;
    return b.y - a.y;
  });
  const data = sorted.map((p) => ({ x: p.x, y: p.y }));
  const rows = mergeSeriesRows([{ ...series, points: sorted }]);

  return (
    <ChartFrame
      kind="bar-horizontal"
      summary={summary ?? autoSummary('Barra horizontal', [series])}
      snapshot={snapshot} indicative={indicative} notYetCollected={notYetCollected}
      accessibleTable={buildAccessibleSeriesTable([{ ...series, points: sorted }], series.label, categoryLabel, valueFormatter)}
      overlay={<ChartTooltipLayer rows={rows} series={[series]} valueFormatter={valueFormatter} orientation="bar" />}
    >
      <RBarChart width={width} height={height} data={data} layout="vertical" accessibilityLayer={false}>
        <CartesianGrid horizontal={false} vertical stroke={GRID_STROKE} />
        {/* AC-3 — the value axis has no exposed domain prop: [0, 'auto'] is the
            only baseline this primitive can render, so a truncated axis is not
            expressible. */}
        <XAxis type="number" domain={[0, 'auto']} tick={TICK_STYLE} tickLine={false} axisLine={false} tickCount={MAX_Y_TICKS} />
        <YAxis type="category" dataKey="x" tick={TICK_STYLE} tickLine={false} axisLine={false} width={96} />
        <Bar dataKey="y" fill={seriesColour(0)} isAnimationActive={false} />
      </RBarChart>
    </ChartFrame>
  );
}

// ── 5. Stacked horizontal bar (composition) ─────────────────────────────────

export interface StackedBarChartProps extends ChartCommonProps {
  series: readonly ChartSeries[];
  categoryLabel?: string;
}

export function StackedBarChart({
  series, width = 560, height = 280, snapshot, indicative, notYetCollected,
  summary, valueFormatter = defaultFormatter, categoryLabel = 'categoria',
}: StackedBarChartProps) {
  for (const s of series) assertNoCoercedGap(s.points, s.id);
  const rows = mergeSeriesRows(series);
  const data = rows.map((row) => ({ x: row.x, ...row.values }));

  return (
    <ChartFrame
      kind="stacked-bar-horizontal"
      summary={summary ?? autoSummary('Barra empilhada', series)}
      snapshot={snapshot} indicative={indicative} notYetCollected={notYetCollected}
      accessibleTable={buildAccessibleSeriesTable(series, series.map((s) => s.label).join(' / '), categoryLabel, valueFormatter)}
      overlay={(
        <>
          <ul className="vyra-chart-legend" aria-label={translate('chart.legend')}>
            {series.map((s, i) => (
              <li key={s.id} className="vyra-chart-legend-item vyra-type-label-sm">
                <span aria-hidden="true" className="vyra-chart-swatch" style={{ background: seriesColour(i) }} />
                {s.label}
              </li>
            ))}
          </ul>
          <ChartTooltipLayer rows={rows} series={series} valueFormatter={valueFormatter} orientation="bar" />
        </>
      )}
    >
      <RBarChart width={width} height={height} data={data} layout="vertical" accessibilityLayer={false}>
        <CartesianGrid horizontal={false} vertical stroke={GRID_STROKE} />
        <XAxis type="number" domain={[0, 'auto']} tick={TICK_STYLE} tickLine={false} axisLine={false} tickCount={MAX_Y_TICKS} />
        <YAxis type="category" dataKey="x" tick={TICK_STYLE} tickLine={false} axisLine={false} width={96} />
        {series.map((s, i) => (
          <Bar key={s.id} dataKey={s.id} name={s.label} stackId="stack" fill={seriesColour(i)} isAnimationActive={false} />
        ))}
      </RBarChart>
    </ChartFrame>
  );
}

// ── 6. Meter (linear, target tick) ──────────────────────────────────────────

export interface MeterProps extends ChartCommonProps {
  label: string;
  value: number;
  target: number;
  max: number;
}

export function Meter({
  label, value, target, max, width = 320, height = 48,
  snapshot, indicative, notYetCollected, summary, valueFormatter = defaultFormatter,
}: MeterProps) {
  const data = [{ x: label, y: value }];
  const table = buildAccessibleSeriesTable(
    [{ id: 'value', label, points: [{ x: translate('chart.target'), y: target }, { x: label, y: value }] }],
    label, translate('chart.tableColumnPeriod'), valueFormatter,
  );

  return (
    <ChartFrame
      kind="meter"
      summary={summary ?? `${label}: ${valueFormatter(value)} / ${valueFormatter(target)}`}
      snapshot={snapshot} indicative={indicative} notYetCollected={notYetCollected}
      accessibleTable={table}
    >
      <RBarChart width={width} height={height} data={data} layout="vertical" accessibilityLayer={false}>
        <XAxis type="number" domain={[0, max]} hide />
        <YAxis type="category" dataKey="x" hide />
        <Bar dataKey="y" fill={seriesColour(0)} isAnimationActive={false} barSize={12} />
        <ReferenceLine x={target} stroke={SEMANTIC_CSS_VARS['border-strong']} strokeWidth={2} />
      </RBarChart>
    </ChartFrame>
  );
}

// ── 7. Sparkline (no axes, no tooltip) ──────────────────────────────────────

export interface SparklineProps {
  series: ChartSeries;
  width?: number;
  height?: number;
  summary?: string;
  valueFormatter?: (y: number) => string;
}

/** §12.2 — trend only. No axes, no tooltip, no snapshot chrome: it lives inside a row or tile. */
export function Sparkline({
  series, width = 96, height = 24, summary, valueFormatter = defaultFormatter,
}: SparklineProps) {
  assertNoCoercedGap(series.points, series.id);
  const data = series.points.map((p) => ({ x: p.x, y: p.y }));

  return (
    <ChartFrame
      kind="sparkline"
      summary={summary ?? autoSummary('Sparkline', [series])}
      accessibleTable={buildAccessibleSeriesTable([series], series.label, 'x', valueFormatter)}
    >
      <RLineChart width={width} height={height} data={data} accessibilityLayer={false}>
        <Line dataKey="y" stroke={seriesColour(0)} strokeWidth={1.5} dot={false} connectNulls={false} isAnimationActive={false} />
      </RLineChart>
    </ChartFrame>
  );
}

// ── 8. Calendar heat grid (sequential palette) ──────────────────────────────

export interface HeatCell {
  readonly date: string;
  /** null = no activity collected (a gap, not zero-activity). */
  readonly value: number | null;
}

export interface CalendarHeatGridProps {
  cells: readonly HeatCell[];
  label: string;
  max: number;
  summary?: string;
  valueFormatter?: (y: number) => string;
}

/** §12.2 — density over a period. Recharts has no native heat-map chart, so this is plain, token-driven SVG. */
export function CalendarHeatGrid({ cells, label, max, summary, valueFormatter = defaultFormatter }: CalendarHeatGridProps) {
  const step = (value: number) => {
    const ratio = max <= 0 ? 0 : Math.min(1, Math.max(0, value / max));
    const index = Math.min(VIZ_SEQUENTIAL.length - 1, Math.floor(ratio * VIZ_SEQUENTIAL.length));
    return VIZ_SEQUENTIAL[index]!;
  };

  const table = buildAccessibleSeriesTable(
    [{ id: 'value', label, points: cells.map((c) => ({ x: c.date, y: c.value })) }],
    label, translate('chart.tableColumnPeriod'), valueFormatter,
  );

  return (
    <ChartFrame
      kind="calendar-heat"
      summary={summary ?? `${label}: ${cells.length} dias`}
      accessibleTable={table}
    >
      {/* Presentational only (inside role="img") — no ARIA grid role: a
          gridcell requires a row/grid ancestor structure axe enforces, and
          the accessible table above is the real data equivalent (§12.5). */}
      <div className="vyra-heat-grid">
        {cells.map((cell) => (
          <div
            key={cell.date}
            className="vyra-heat-cell"
            data-gap={cell.value === null || undefined}
            title={`${cell.date}: ${cell.value === null ? translate('chart.gap') : valueFormatter(cell.value)}`}
            style={{ background: cell.value === null ? undefined : step(cell.value) }}
          />
        ))}
      </div>
    </ChartFrame>
  );
}

/** AC-1 — the fixed, closed set of eight chart primitives (P18.16 coverage). */
export const CHART_PRIMITIVES = [
  'LineChart', 'MultiLineChart', 'AreaChart', 'BarChart',
  'StackedBarChart', 'Meter', 'Sparkline', 'CalendarHeatGrid',
] as const;
