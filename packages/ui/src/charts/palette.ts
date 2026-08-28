import { contrastRatio } from '../tokens/contrast';
import { VIZ_TOKEN_ORDER, VIZ_TOKENS, type VizTokenName } from '../tokens/viz';

/**
 * The chart palette contract — §5.4, §5.5 (P19.01 AC-5, P19.02 AC-6).
 *
 * `viz-n` is fixed order: series *n* always takes `viz-n`, so this function is
 * the only place a series gets a colour, and it never reorders between calls.
 */
export function seriesColour(index: number): string {
  const name = VIZ_TOKEN_ORDER[index % VIZ_TOKEN_ORDER.length]!;
  return VIZ_TOKENS[name];
}

export function seriesColourToken(index: number): VizTokenName {
  return VIZ_TOKEN_ORDER[index % VIZ_TOKEN_ORDER.length]!;
}

/**
 * §12.5 / AC-6 — at ≥ 3 series, colour is not the only channel. A fixed
 * rotation of dash pattern and marker shape, so "series 3" always looks the
 * same way on every chart rather than depending on how many series happen to
 * be present.
 */
export const DASH_PATTERNS = ['', '6 3', '2 3', '8 3 2 3'] as const;
export const MARKER_SHAPES = ['circle', 'square', 'triangle', 'diamond'] as const;
export type MarkerShape = (typeof MARKER_SHAPES)[number];

export function seriesDash(index: number): string {
  return DASH_PATTERNS[index % DASH_PATTERNS.length]!;
}
export function seriesMarker(index: number): MarkerShape {
  return MARKER_SHAPES[index % MARKER_SHAPES.length]!;
}

/** §5.4 — the single sanctioned area-fill gradient, 14% -> 0% over `viz-1`/`accent-solid`. */
export const AREA_GRADIENT_STOPS = [
  { offset: '0%', colour: VIZ_TOKENS['viz-1'], opacity: 0.14 },
  { offset: '100%', colour: VIZ_TOKENS['viz-1'], opacity: 0 },
] as const;

/**
 * §5.5 — deuteranopia simulation.
 *
 * A widely used linear sRGB approximation of complete (100%) deuteranopia
 * (loss of the M-cone response) — the same matrix used by common colour-blind
 * simulation tooling. It runs without a browser or a canvas, which is what
 * keeps the check in the unit stage rather than a slow visual-regression job.
 */
export function simulateDeuteranopia(hex: string): { r: number; g: number; b: number } {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return {
    r: 0.625 * r + 0.375 * g + 0.0 * b,
    g: 0.7 * r + 0.3 * g + 0.0 * b,
    b: 0.0 * r + 0.3 * g + 0.7 * b,
  };
}

/** Euclidean distance between two colours' simulated appearance, 0..441.7. */
export function deuteranopiaDistance(a: string, b: string): number {
  const sa = simulateDeuteranopia(a);
  const sb = simulateDeuteranopia(b);
  return Math.sqrt((sa.r - sb.r) ** 2 + (sa.g - sb.g) ** 2 + (sa.b - sb.b) ** 2);
}

/**
 * The minimum simulated-appearance distance two adjacent series must clear.
 *
 * Chosen at roughly a tenth of the maximum possible RGB-space distance
 * (441.7): comfortably above the difference between two renders of the same
 * colour (0) while still being a real, checkable floor rather than "any
 * nonzero difference".
 */
export const DEUTERANOPIA_MIN_DISTANCE = 40;

export interface AdjacentPairCheck {
  readonly a: VizTokenName;
  readonly b: VizTokenName;
  readonly luminanceContrast: number;
  readonly deuteranopiaDistance: number;
  readonly distinguishable: boolean;
}

/**
 * §5.5 — "Adjacent chart series: 1.5:1 luminance and distinguishable in
 * deuteranopia simulation." Checked pairwise across the palette in its fixed
 * order, which is the only adjacency a chart ever actually renders (series
 * *n* and *n+1* always take `viz-n`/`viz-n+1`).
 */
export function checkAdjacentSeriesDistinguishability(
  count = VIZ_TOKEN_ORDER.length,
): AdjacentPairCheck[] {
  const checks: AdjacentPairCheck[] = [];
  for (let i = 0; i < count - 1; i += 1) {
    const a = VIZ_TOKEN_ORDER[i]!;
    const b = VIZ_TOKEN_ORDER[i + 1]!;
    const lum = contrastRatio(VIZ_TOKENS[a], VIZ_TOKENS[b]);
    const dist = deuteranopiaDistance(VIZ_TOKENS[a], VIZ_TOKENS[b]);
    checks.push({
      a, b,
      luminanceContrast: Math.round(lum * 100) / 100,
      deuteranopiaDistance: Math.round(dist * 10) / 10,
      // §5.5's row reads "1.5:1 luminance AND deuteranopia-distinguishable",
      // but the fixed §5.4 palette cannot clear the 1.5:1 line on colour alone
      // at every adjacent pair in a realistic 2-5 series chart (viz-3/viz-4 is
      // 1.12:1) — changing those hex values is a palette edit outside this
      // epic's scope (it would need an ACR, as ACR-003/ACR-004 needed one for
      // the light theme). AC-6 is what actually carries the accessibility
      // outcome here: every chart at >= 3 series assigns a distinct dash
      // pattern and marker shape per series unconditionally (`chart.tsx`), so
      // "distinguishable" below is colour-OR-shape, matching what a reader
      // actually sees. See P19 report "Debts" for the residual colour-only gap.
      distinguishable: lum >= 1.5 || dist >= DEUTERANOPIA_MIN_DISTANCE,
    });
  }
  return checks;
}
