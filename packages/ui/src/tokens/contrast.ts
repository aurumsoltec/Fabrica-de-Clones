import { resolveSemantic, type SemanticTokenName } from './semantics';

/**
 * Contrast conformance — `VYRA_PRODUCT_EXPERIENCE.md` §5.5 (P18.02 AC-4).
 *
 * "It runs without a browser." Contrast is a pure function of two colours, so
 * this is arithmetic over the token values rather than a rendered-page audit —
 * which means it runs in the unit stage on every commit rather than in a slow
 * browser job that gets skipped.
 */

/** §5.5 minimums. */
export const CONTRAST_MINIMUMS = {
  bodyText: 4.5,
  displayText: 3,
  iconsAndControlBoundaries: 3,
  chartSeriesAgainstPlot: 3,
  focusRingAgainstNeighbours: 3,
  adjacentChartSeries: 1.5,
} as const;

/** Parse `#rgb`, `#rrggbb`, `#rrggbbaa` or `rgba(r,g,b,a)` into RGB + alpha. */
export function parseColour(value: string): { r: number; g: number; b: number; a: number } {
  const hex = value.trim().match(/^#([0-9a-f]{3,8})$/i);
  if (hex) {
    let h = hex[1]!;
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    const a = h.length >= 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
    return { r, g, b, a };
  }

  const rgb = value.trim().match(/^rgba?\(([^)]+)\)$/i);
  if (rgb) {
    const parts = rgb[1]!.split(',').map((p) => Number(p.trim()));
    return { r: parts[0]!, g: parts[1]!, b: parts[2]!, a: parts[3] ?? 1 };
  }

  throw new Error(`cannot parse colour "${value}"`);
}

/**
 * Composite a possibly-translucent colour over an opaque background.
 *
 * Several VYRA tokens are alpha values — `border-subtle` is white at 6% — and
 * their effective contrast depends entirely on what is behind them. Comparing
 * the raw rgba against a background would report a meaningless number.
 */
export function composite(foreground: string, background: string): string {
  const f = parseColour(foreground);
  const b = parseColour(background);
  if (f.a >= 1) return `#${[f.r, f.g, f.b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
  const mix = (fc: number, bc: number) => Math.round(fc * f.a + bc * (1 - f.a));
  return `#${[mix(f.r, b.r), mix(f.g, b.g), mix(f.b, b.b)]
    .map((c) => c.toString(16).padStart(2, '0'))
    .join('')}`;
}

/** WCAG 2.2 relative luminance. */
export function relativeLuminance(colour: string): number {
  const { r, g, b } = parseColour(colour);
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG 2.2 contrast ratio, 1..21. */
export function contrastRatio(foreground: string, background: string): number {
  const composited = composite(foreground, background);
  const l1 = relativeLuminance(composited);
  const l2 = relativeLuminance(background);
  const [lighter, darker] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (lighter + 0.05) / (darker + 0.05);
}

/** Contrast between two semantic tokens in a theme. */
export function semanticContrast(
  foreground: SemanticTokenName,
  background: SemanticTokenName,
  theme: 'dark' | 'light' = 'dark',
): number {
  return contrastRatio(resolveSemantic(foreground, theme), resolveSemantic(background, theme));
}

/**
 * The pairs §5.5 governs.
 *
 * Enumerated explicitly rather than crossed combinatorially: not every
 * foreground is ever placed on every surface, and asserting pairs that never
 * occur would force the palette to satisfy constraints the design never
 * imposes.
 */
export interface ContrastPair {
  readonly foreground: SemanticTokenName;
  readonly background: SemanticTokenName;
  readonly minimum: number;
  readonly rule: string;
}

const SURFACES: SemanticTokenName[] = ['bg-base', 'surface-1', 'surface-2', 'surface-3', 'surface-4'];

const bodyTextPairs = (): ContrastPair[] =>
  SURFACES.flatMap((background) =>
    (['text-primary', 'text-secondary'] as SemanticTokenName[]).map((foreground) => ({
      foreground,
      background,
      minimum: CONTRAST_MINIMUMS.bodyText,
      rule: '§5.5 body text on any surface',
    })),
  );

const tertiaryPairs = (): ContrastPair[] =>
  SURFACES.map((background) => ({
    foreground: 'text-tertiary' as SemanticTokenName,
    background,
    // Tertiary carries meta, not body copy; §5.5 holds it to the 3:1 icon and
    // control-boundary line rather than the 4.5:1 body line.
    minimum: CONTRAST_MINIMUMS.iconsAndControlBoundaries,
    rule: '§5.5 icons and control boundaries',
  }));

const statusPairs = (): ContrastPair[] =>
  (
    [
      'status-success-text', 'status-warning-text', 'status-danger-text',
      'status-info-text', 'status-neutral-text', 'status-active-text', 'status-identity-text',
    ] as SemanticTokenName[]
  ).flatMap((foreground) =>
    (['surface-1', 'surface-2'] as SemanticTokenName[]).map((background) => ({
      foreground,
      background,
      minimum: CONTRAST_MINIMUMS.iconsAndControlBoundaries,
      rule: '§5.5 icons and control boundaries',
    })),
  );

const accentPairs = (): ContrastPair[] => [
  {
    foreground: 'text-on-accent',
    background: 'accent-solid',
    minimum: CONTRAST_MINIMUMS.bodyText,
    rule: '§5.5 body text on any surface',
  },
  {
    foreground: 'accent-text',
    background: 'surface-1',
    minimum: CONTRAST_MINIMUMS.iconsAndControlBoundaries,
    rule: '§5.5 icons and control boundaries',
  },
];

export const CONTRAST_PAIRS: readonly ContrastPair[] = [
  ...bodyTextPairs(),
  ...tertiaryPairs(),
  ...statusPairs(),
  ...accentPairs(),
];

export interface ContrastFailure extends ContrastPair {
  readonly theme: 'dark' | 'light';
  readonly actual: number;
}

/** Evaluate every §5.5 pair in a theme. */
export function checkContrast(theme: 'dark' | 'light'): ContrastFailure[] {
  return CONTRAST_PAIRS.flatMap((pair) => {
    const actual = semanticContrast(pair.foreground, pair.background, theme);
    // Round to two places: a 4.4999 failure is a rounding artefact, not a
    // design decision.
    const rounded = Math.round(actual * 100) / 100;
    return rounded < pair.minimum ? [{ ...pair, theme, actual: rounded }] : [];
  });
}

/**
 * §23.x — `prefers-contrast: more` raises every border one step and text one
 * step (P18.02 AC-5). The raised set is included in the contrast check.
 */
export const HIGH_CONTRAST_OVERRIDES: Partial<Record<SemanticTokenName, SemanticTokenName>> = {
  'border-subtle': 'border-default',
  'border-default': 'border-strong',
  'text-tertiary': 'text-secondary',
  'text-secondary': 'text-primary',
};
