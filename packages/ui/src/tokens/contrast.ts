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
  /**
   * Themes this pair applies to. Omitted means both.
   *
   * Used only where a role's obligation genuinely differs per theme — see the
   * `border-strong` pairs, where ACR-004 fixed light to 3:1 and deliberately
   * left canonical dark alone.
   */
  readonly themes?: readonly ('dark' | 'light')[];
}

const SURFACES: SemanticTokenName[] = ['bg-base', 'surface-1', 'surface-2', 'surface-3', 'surface-4'];

/**
 * §23.x — `prefers-contrast: more` raises every border one step and text one
 * step (P18.02 AC-5). Declared before the pair list because the raised pairs are
 * derived from it at module evaluation.
 */
export const HIGH_CONTRAST_OVERRIDES: Partial<Record<SemanticTokenName, SemanticTokenName>> = {
  'border-subtle': 'border-default',
  'border-default': 'border-strong',
  'text-tertiary': 'text-secondary',
  'text-secondary': 'text-primary',
};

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
      // ACR-003: these are the `-text` roles. A status chip renders a *word*
      // ("Failed", "Running") next to its icon, so the pair is body text and
      // takes the 4.5:1 line, not the 3:1 icon line it was previously held to.
      // The 3:1 line remains correct for the `-fill` roles, which are icon and
      // state only. Both themes clear 4.5:1 (dark's worst pair is 7.06).
      minimum: CONTRAST_MINIMUMS.bodyText,
      rule: '§5.5 body text on any surface',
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
    // ACR-003: accent text is text. Same reasoning as the status `-text` roles.
    minimum: CONTRAST_MINIMUMS.bodyText,
    rule: '§5.5 body text on any surface',
  },
  {
    // ACR-003 pinned `accent-text` on `surface-2` too: the light value is a
    // fill-grade lime and `surface-2` is the tinted surface it most often sits
    // on, which is the weaker of the two pairs (4.79 vs 5.33).
    foreground: 'accent-text',
    background: 'surface-2',
    minimum: CONTRAST_MINIMUMS.bodyText,
    rule: '§5.5 body text on any surface',
  },
];

/**
 * `border-strong` — the one border role that carries a 3:1 obligation (ACR-004).
 *
 * §4.3 assigns it to hover, dragging and emphasis: states where the border *is*
 * the thing identifying the component or its state, which is exactly WCAG
 * 1.4.11's non-text contrast case. `border-subtle` and `border-default` remain
 * unenumerated — a 6%/8% separator is decorative and 1.4.11 exempts it.
 *
 * Light only. Canonical dark sits at 1.62–1.79:1 and ACR-004's approved scope
 * was explicitly the light theme, so raising dark would be an unrequested change
 * to the canonical palette. Recorded in ACR-004 as the residual item.
 */
const borderPairs = (): ContrastPair[] =>
  SURFACES.map((background) => ({
    foreground: 'border-strong' as SemanticTokenName,
    background,
    minimum: CONTRAST_MINIMUMS.iconsAndControlBoundaries,
    rule: '§5.5 icons and control boundaries (WCAG 1.4.11, ACR-004)',
    themes: ['light'] as const,
  }));

const BASE_PAIRS: readonly ContrastPair[] = [
  ...bodyTextPairs(),
  ...tertiaryPairs(),
  ...statusPairs(),
  ...accentPairs(),
  ...borderPairs(),
];

/**
 * P18.02 AC-5 — the `prefers-contrast: more` set, actually evaluated.
 *
 * `HIGH_CONTRAST_OVERRIDES` raises a role one step. AC-5 requires the *raised*
 * set to be in the contrast test, not merely declared: a raised role that fell
 * below its minimum would ship a high-contrast mode that is worse than the
 * default, and nothing would catch it.
 *
 * Raising is expected to increase contrast, so these pairs should pass by
 * construction — which is the point. If one ever fails, the override table is
 * pointing the wrong way.
 *
 * Only foregrounds are substituted: the raised table's other entries are border
 * roles, and borders are not backgrounds in any enumerated pair. See the note on
 * border pairs below.
 */
const raisedContrastPairs = (): ContrastPair[] =>
  BASE_PAIRS.flatMap((pair) => {
    const raised = HIGH_CONTRAST_OVERRIDES[pair.foreground];
    return raised
      ? [{ ...pair, foreground: raised, rule: `§23.x prefers-contrast: more — raised from ${pair.foreground}` }]
      : [];
  });

export const CONTRAST_PAIRS: readonly ContrastPair[] = [
  ...BASE_PAIRS,
  ...raisedContrastPairs(),
];

export interface ContrastFailure extends ContrastPair {
  readonly theme: 'dark' | 'light';
  readonly actual: number;
}

/** Evaluate every §5.5 pair in a theme. */
export function checkContrast(theme: 'dark' | 'light'): ContrastFailure[] {
  return CONTRAST_PAIRS.flatMap((pair) => {
    if (pair.themes && !pair.themes.includes(theme)) return [];
    const actual = semanticContrast(pair.foreground, pair.background, theme);
    // Round to two places: a 4.4999 failure is a rounding artefact, not a
    // design decision.
    const rounded = Math.round(actual * 100) / 100;
    return rounded < pair.minimum ? [{ ...pair, theme, actual: rounded }] : [];
  });
}

