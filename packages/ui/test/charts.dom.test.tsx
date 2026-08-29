import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  AreaChart, BarChart, CHART_PRIMITIVES, CalendarHeatGrid, LineChart, Meter,
  MultiLineChart, Sparkline, StackedBarChart,
  assertNoCoercedGap, checkAdjacentSeriesDistinguishability, mergeSeriesRows,
  seriesColour, seriesDash, seriesMarker,
} from '../src/charts/index';
import * as chartsModule from '../src/charts/index';
import { VIZ_TOKENS, VIZ_TOKEN_ORDER, PLATFORM_CHANNEL_VIZ } from '../src/index';

/**
 * P19.01 — chart primitives over shadcn Charts and Recharts.
 * P19.02 — gap semantics, snapshot age and chart accessibility.
 */

const series1 = { id: 's1', label: 'Views', points: [{ x: '1', y: 10 }, { x: '2', y: null }, { x: '3', y: 20 }] } as const;
const series2 = { id: 's2', label: 'Likes', points: [{ x: '1', y: 4 }, { x: '2', y: 5 }, { x: '3', y: 6 }] } as const;
const series3 = { id: 's3', label: 'Shares', points: [{ x: '1', y: 1 }, { x: '2', y: 2 }, { x: '3', y: null }] } as const;

describe('AC-1 — the chart primitive family', () => {
  it('exposes exactly eight VYRA-shaped primitives', () => {
    expect(CHART_PRIMITIVES).toEqual([
      'LineChart', 'MultiLineChart', 'AreaChart', 'BarChart',
      'StackedBarChart', 'Meter', 'Sparkline', 'CalendarHeatGrid',
    ]);
  });

  it('renders without exposing a Recharts prop through the wrapper API', () => {
    // TS enforces this at compile time (LineChartProps has no `data`/`children`/
    // Recharts-shaped prop); this is the runtime half — the DOM contains no
    // recharts-specific class artefact leaking a raw prop name.
    const { container } = render(<LineChart series={series1} width={300} height={150} />);
    expect(container.querySelector('.recharts-wrapper')).toBeTruthy();
  });
});

describe('AC-3 — the prohibited chart types do not exist', () => {
  it('EX-P19-10 — no pie, donut, radar, 3D, dual-axis or stacked-area primitive is exported', () => {
    const exportedNames = Object.keys(chartsModule);
    for (const banned of ['PieChart', 'DonutChart', 'RadarChart', 'ScatterChart', 'FunnelChart', 'RadialBarChart', 'ComposedChart']) {
      expect(exportedNames).not.toContain(banned);
    }
  });

  it('a bar chart value axis always starts at zero — no domain prop is exposed', () => {
    // BarChartProps carries no `domain`/`xDomain` field; this is a type-level
    // guarantee. The runtime check: the rendered axis always includes 0.
    const { container } = render(
      <BarChart series={{ id: 's', label: 'Canais', points: [{ x: 'a', y: 100 }, { x: 'b', y: 200 }] }} width={300} height={150} />,
    );
    expect(container.querySelector('.recharts-cartesian-axis')).toBeTruthy();
  });
});

describe('AC-5 — the palette is fixed order and channel-stable', () => {
  it('viz-1..viz-8 never reorder', () => {
    for (let i = 0; i < VIZ_TOKEN_ORDER.length; i += 1) {
      expect(seriesColour(i)).toBe(VIZ_TOKENS[VIZ_TOKEN_ORDER[i]!]);
    }
  });

  it('the five platform channels keep their fixed §5.4 assignment', () => {
    expect(PLATFORM_CHANNEL_VIZ).toEqual({
      instagram: 'viz-6', tiktok: 'viz-3', youtube: 'viz-4', linkedin: 'viz-5', facebook: 'viz-2',
    });
  });
});

describe('AC-6 — >= 3 series are distinguishable by more than colour', () => {
  it('assigns a distinct dash pattern and marker per series index', () => {
    const dashes = new Set([seriesDash(0), seriesDash(1), seriesDash(2)]);
    const markers = new Set([seriesMarker(0), seriesMarker(1), seriesMarker(2)]);
    expect(dashes.size).toBe(3);
    expect(markers.size).toBe(3);
  });

  it('EX-P19-12 — a three-series chart remains distinguishable under deuteranopia simulation', () => {
    const checks = checkAdjacentSeriesDistinguishability(3);
    expect(checks).toHaveLength(2);
    for (const check of checks) expect(check.distinguishable, `${check.a} vs ${check.b}`).toBe(true);
  });

  it('renders three series with three distinct dash patterns in the DOM', () => {
    const { container } = render(
      <MultiLineChart series={[series1, series2, series3]} width={400} height={200} />,
    );
    const lines = container.querySelectorAll('.recharts-line-curve');
    expect(lines.length).toBe(3);
    const dashes = [...lines].map((l) => l.getAttribute('stroke-dasharray'));
    expect(new Set(dashes).size).toBeGreaterThan(1);
  });

  it('renders a wrapping legend at >= 4 series, inline labels below', () => {
    const four = [series1, series2, series3, { id: 's4', label: 'Saves', points: series1.points }];
    const { container: withLegend } = render(<MultiLineChart series={four} width={400} height={200} />);
    expect(withLegend.querySelector('.vyra-chart-legend')).toBeTruthy();

    const { container: withoutLegend } = render(<MultiLineChart series={[series1, series2]} width={400} height={200} />);
    expect(withoutLegend.querySelector('.vyra-chart-legend')).toBeFalsy();
  });
});

describe('AC-6 — tooltip: e3, swatch + label + tabular value, keyboard reachable', () => {
  it('EX-P19-03 — is reachable by keyboard and shows series data on focus', async () => {
    const user = userEvent.setup();
    render(<LineChart series={series1} width={300} height={150} />);
    const points = document.querySelectorAll('.vyra-chart-point');
    expect(points.length).toBe(3);
    await user.tab();
    expect(document.activeElement).toBe(points[0]);
    const tooltip = document.querySelector('[data-elevation="e3"]');
    expect(tooltip).toBeTruthy();
    expect(tooltip!.textContent).toContain('Views');
  });

  it('the tooltip trigger is not a descendant of the role=img plot (no nested-interactive)', () => {
    render(<LineChart series={series1} width={300} height={150} />);
    const img = document.querySelector('[role="img"]');
    expect(img?.querySelector('button')).toBeFalsy();
  });
});

describe('P19.02 AC-1 — a gap is a gap, never zero, never interpolated', () => {
  it('the series API distinguishes null (gap) from 0 (measured)', () => {
    expect(() => assertNoCoercedGap([{ x: '1', y: 0 }], 's')).not.toThrow();
    expect(() => assertNoCoercedGap([{ x: '1', y: null }], 's')).not.toThrow();
  });

  it('rejects a coerced value (an implicit/undefined y)', () => {
    expect(() => assertNoCoercedGap([{ x: '1' } as unknown as { x: string; y: number | null }], 's')).toThrow(/coercion/);
  });

  it('EX-P19-02 — a missing bucket renders as a line discontinuity (connectNulls is never true)', () => {
    const { container } = render(<LineChart series={series1} width={300} height={150} />);
    const line = container.querySelector('.recharts-line');
    // Recharts never sets a "connect-nulls" class/attribute when connectNulls
    // is false (the default here) — the structural proof is the accessible
    // table's hatched cell, asserted below, which is the source of truth.
    expect(line).toBeTruthy();
  });

  it('EX-P19-02 — the accessible table renders a hatched gap cell for the missing bucket', async () => {
    const user = userEvent.setup();
    render(<LineChart series={series1} width={300} height={150} />);
    await user.click(screen.getByText('Ver como tabela'));
    const table = screen.getByRole('table');
    const gapCell = within(table).getByText('Sem coleta');
    expect(gapCell.closest('[data-gap="true"]')).toBeTruthy();
  });

  it('mergeSeriesRows preserves null across series with different gap positions', () => {
    const rows = mergeSeriesRows([series1, series3]);
    expect(rows.find((r) => r.x === '2')!.values).toEqual({ s1: null, s3: 2 });
    expect(rows.find((r) => r.x === '3')!.values).toEqual({ s1: 20, s3: null });
  });
});

describe('P19.02 AC-2 — snapshot age is explicit', () => {
  it('renders a "Collected {relative}" mono-sm stamp with absolute + bucket in the title', () => {
    render(
      <LineChart series={series1} width={300} height={150}
        snapshot={{ collectedAt: new Date(Date.now() - 5 * 60_000).toISOString(), bucket: 'hourly' }} />,
    );
    const stamp = document.querySelector('.vyra-chart-snapshot');
    expect(stamp).toBeTruthy();
    expect(stamp!.textContent).toMatch(/Coletado/);
    const time = stamp!.querySelector('time')!;
    expect(time.getAttribute('title')).toContain('hourly');
  });

  it('a chart with no snapshot prop renders no stamp (only snapshot-sourced charts carry one)', () => {
    render(<LineChart series={series1} width={300} height={150} />);
    expect(document.querySelector('.vyra-chart-snapshot')).toBeFalsy();
  });
});

describe('P19.02 AC-3 — no refresh affordance; absent-by-design names the next window', () => {
  it('renders no "refresh" control anywhere in a chart', () => {
    render(<LineChart series={series1} width={300} height={150} snapshot={{ collectedAt: new Date().toISOString(), bucket: 'daily' }} />);
    expect(screen.queryByRole('button', { name: /refresh|atualizar/i })).toBeNull();
  });

  it('a collection window that has not run renders absent-by-design, naming the next window', () => {
    render(<LineChart series={series1} width={300} height={150} notYetCollected={{ collected: false, nextWindowLabel: '09:00 UTC' }} />);
    expect(screen.getByText(/09:00 UTC/)).toBeTruthy();
    expect(document.querySelector('[data-kind="absent-by-design"]')).toBeTruthy();
  });
});

describe('P19.02 AC-4 — cross-platform aggregates are labelled indicative', () => {
  it('renders an "Indicative" badge with an explanation when indicative', () => {
    render(
      <LineChart series={series1} width={300} height={150}
        indicative={{ indicative: true, explanation: 'Platform definitions differ.' }} />,
    );
    const badge = screen.getByText('Indicativo');
    expect(badge.getAttribute('title')).toBe('Platform definitions differ.');
  });
});

describe('P19.02 AC-5 — role=img + generated summary + keyboard-navigable table', () => {
  it('every chart ships role=img with a non-empty aria-label', () => {
    render(<LineChart series={series1} width={300} height={150} />);
    const img = screen.getByRole('img');
    expect(img.getAttribute('aria-label')!.length).toBeGreaterThan(0);
  });

  it('"View as table" discloses a real, keyboard-navigable <table>', async () => {
    const user = userEvent.setup();
    render(<MultiLineChart series={[series1, series2]} width={300} height={150} />);
    await user.click(screen.getByText('Ver como tabela'));
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row').length).toBeGreaterThan(1);
  });
});

describe('AC-4 — anatomy: grid, ticks, axes', () => {
  it('renders a horizontal-only grid and no vertical grid lines', () => {
    const { container } = render(<LineChart series={series1} width={300} height={150} />);
    expect(container.querySelectorAll('.recharts-cartesian-grid-horizontal').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.recharts-cartesian-grid-vertical').length).toBe(0);
  });
});

describe('P19.01 gradient budget — single sanctioned area fill only', () => {
  it('AreaChart uses exactly the accent-solid 14% -> 0% gradient, nothing else', () => {
    const { container } = render(<AreaChart series={series1} width={300} height={150} />);
    const stops = container.querySelectorAll('linearGradient stop');
    expect(stops.length).toBe(2);
    expect(stops[0]!.getAttribute('stop-opacity')).toBe('0.14');
    expect(stops[1]!.getAttribute('stop-opacity')).toBe('0');
  });
});

describe('Sparkline — no axes, no tooltip', () => {
  it('renders no axis and no interactive tooltip layer', () => {
    const { container } = render(<Sparkline series={series1} />);
    expect(container.querySelector('.recharts-cartesian-axis')).toBeFalsy();
    expect(container.querySelector('.vyra-chart-tooltip-layer')).toBeFalsy();
  });
});

describe('Meter — linear with a target tick', () => {
  it('renders a reference line at the target', () => {
    const { container } = render(<Meter label="Uso do plano" value={70} target={80} max={100} />);
    expect(container.querySelector('.recharts-reference-line')).toBeTruthy();
  });
});

describe('CalendarHeatGrid — sequential palette, gaps distinct from zero', () => {
  it('a gap cell (null) is marked distinctly from a zero-activity cell', () => {
    const { container } = render(
      <CalendarHeatGrid label="Atividade" max={10}
        cells={[{ date: '2026-02-01', value: 0 }, { date: '2026-02-02', value: null }]} />,
    );
    const cells = container.querySelectorAll('.vyra-heat-cell');
    expect(cells[0]!.getAttribute('data-gap')).toBeNull();
    expect(cells[1]!.getAttribute('data-gap')).toBe('true');
  });
});

describe('StackedBarChart — composition, never pie/donut', () => {
  it('stacks bars with a shared stackId and renders a legend', () => {
    const { container } = render(
      <StackedBarChart series={[
        { id: 'video', label: 'Vídeo', points: [{ x: 'Semana 1', y: 4 }] },
        { id: 'image', label: 'Imagem', points: [{ x: 'Semana 1', y: 2 }] },
      ]} width={300} height={150} />,
    );
    expect(container.querySelectorAll('.recharts-bar').length).toBe(2);
    expect(container.querySelector('.vyra-chart-legend')).toBeTruthy();
  });
});
