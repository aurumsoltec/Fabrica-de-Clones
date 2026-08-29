/**
 * Non-colour token scales — `VYRA_PRODUCT_EXPERIENCE.md` §6, §7, §8, §9, §10.
 *
 * P18.03 typography, P18.04 spacing/breakpoints/density, P18.05
 * radius/border/elevation/glow, P18.06 motion.
 *
 * Transcribed from the document's tables. Like `primitives.ts`, this file is
 * the only place these raw values appear; components consume the semantic
 * names, and the token lint enforces it.
 */

// ── §6.2 Typography ────────────────────────────────────────────────────────

/**
 * A type role is **indivisible**: size, line-height, tracking and weight travel
 * together (P18.03 AC-1). A component that sets a size without its matching
 * line-height and tracking is setting a different role by accident, which is
 * why the role — not the size — is the unit.
 */
export interface TypeRole {
  readonly size: string;
  readonly line: number;
  readonly tracking: string;
  readonly weight: number;
  /** §6.2 — mandatory on every metric-* and mono-* role. */
  readonly tabularFigures: boolean;
  readonly use: string;
}

const role = (
  size: number,
  line: number,
  tracking: string,
  weight: number,
  use: string,
  tabularFigures = false,
): TypeRole => ({ size: `${size}px`, line, tracking, weight, tabularFigures, use });

export const TYPE_ROLES = {
  'display-2xl': role(72, 1.0, '-0.04em', 620, 'Marketing-grade hero inside product'),
  'display-xl': role(56, 1.02, '-0.035em', 620, 'Empty-state hero, onboarding step title'),
  'display-lg': role(44, 1.05, '-0.03em', 600, 'Screen hero on portal-dashboard'),
  'metric-xl': role(40, 1.0, '-0.03em', 600, 'Primary KPI', true),
  'metric-lg': role(32, 1.05, '-0.025em', 600, 'Secondary KPI', true),
  'metric-md': role(24, 1.1, '-0.02em', 600, 'Tile number, table summary row', true),
  'heading-xl': role(28, 1.15, '-0.02em', 600, 'Page title'),
  'heading-lg': role(22, 1.2, '-0.015em', 600, 'Section title'),
  'heading-md': role(18, 1.3, '-0.01em', 600, 'Card title, drawer title'),
  'heading-sm': role(15, 1.35, '-0.005em', 600, 'Sub-section, table group header'),
  'body-lg': role(16, 1.55, '0', 400, 'Script body, long-form reading'),
  'body-md': role(14, 1.55, '0', 400, 'Default UI text'),
  'body-sm': role(13, 1.5, '0', 400, 'Helper text, table cell secondary'),
  'label-md': role(13, 1.2, '0.005em', 500, 'Form label, button, tab'),
  'label-sm': role(11, 1.2, '0.06em', 600, 'Eyebrow — uppercase section label'),
  'mono-md': role(13, 1.5, '0', 400, 'Ids, correlation ids, checksums', true),
  'mono-sm': role(11, 1.45, '0.02em', 400, 'Axis labels, timestamps, chart ticks', true),
} as const;

export type TypeRoleName = keyof typeof TYPE_ROLES;

/**
 * §6.1 — the two self-hosted families. No external font request is ever
 * made. These are `var()` references, not literal family names: `apps/web/
 * src/app/fonts.ts` self-hosts via `next/font/local` (the `geist` package),
 * which names its own generated custom properties `--font-geist-sans`/
 * `--font-geist-mono` — a fixed convention of that package, applied to
 * `<html>` via `fontVariables`, not something this token layer invents.
 * `--vyra-font-sans`/`--vyra-font-mono` (below, rendered by `tokens/css.ts`)
 * bridge to those; every component references only the `--vyra-*` name,
 * never the underlying Next-specific one (P24 found and fixed: this bridge
 * was previously never rendered into CSS at all, so `font-family: var(
 * --vyra-font-sans)` resolved to nothing and every screen silently fell
 * back to the browser default serif/sans stack).
 */
export const FONT_FAMILIES = {
  'font-sans': 'var(--font-geist-sans, ui-sans-serif, system-ui, sans-serif)',
  'font-mono': 'var(--font-geist-mono, ui-monospace, SFMono-Regular, monospace)',
} as const;

// ── §7.1 Spacing ───────────────────────────────────────────────────────────

/** 4px base unit. Nothing in the product uses a value outside this scale. */
export const SPACING_SCALE = {
  'space-0': 0,
  'space-1': 2,
  'space-2': 4,
  'space-3': 8,
  'space-4': 12,
  'space-5': 16,
  'space-6': 20,
  'space-7': 24,
  'space-8': 32,
  'space-9': 40,
  'space-10': 48,
  'space-11': 64,
  'space-12': 80,
  'space-13': 96,
  'space-14': 128,
} as const;

export type SpaceTokenName = keyof typeof SPACING_SCALE;

/**
 * §7.2 — content stacks use exactly three gaps. "A fourth value means the
 * hierarchy is wrong", so the sanctioned set is named rather than left to
 * judgement.
 */
export const STACK_GAPS = {
  'gap-within-component': 'space-5',
  'gap-between-components': 'space-8',
  'gap-between-sections': 'space-10',
} as const;

// ── §8 Breakpoints and density ─────────────────────────────────────────────

/** §8.1 — declared once, consumed by Tailwind, density and the tests. */
export const BREAKPOINTS = {
  xs: 360,
  sm: 480,
  md: 768,
  lg: 1024,
  xl: 1280,
  '2xl': 1440,
  '3xl': 1920,
} as const;

export type BreakpointName = keyof typeof BREAKPOINTS;

/** §8.2 — the 12-column grid. */
export const GRID = {
  columns: 12,
  gutterAtLg: 24,
  gutterBelowLg: 16,
  contentMax: 1440,
  readingColumnMax: 760,
} as const;

/** §8.3 — the seven standard layouts. */
export const STANDARD_LAYOUTS = [
  'L-dashboard',
  'L-collection',
  'L-object',
  'L-workspace',
  'L-focus',
  'L-board',
  'L-calendar',
] as const;
export type StandardLayout = (typeof STANDARD_LAYOUTS)[number];

/**
 * PD-08 — density follows the operator, implemented as **data** (P18.04 AC-4).
 *
 * A component that branches on density in code fails the lint. Density is a
 * root-level token override, so a primitive is written once and both modes fall
 * out of the tokens.
 */
export const DENSITY_MODES = ['comfortable', 'compact'] as const;
export type DensityMode = (typeof DENSITY_MODES)[number];

export const DENSITY_TOKENS: Readonly<Record<DensityMode, Readonly<Record<string, string>>>> = {
  // Portal — comfortable.
  comfortable: {
    'control-h': '36px',
    'row-h': '52px',
    'row-h-compact': '44px',
    'card-pad': '20px',
    'stack-gap': '16px',
    'font-body': '14px',
  },
  // Studio / Control — dense.
  compact: {
    'control-h': '28px',
    'row-h': '36px',
    'row-h-compact': '32px',
    'card-pad': '12px',
    'stack-gap': '12px',
    'font-body': '13px',
  },
};

/** §23.4 / WCAG 2.2 SC 2.5.8 — minimum touch targets, in both modes. */
export const TOUCH_TARGET_MIN_PX = 24;
export const TOUCH_TARGET_COARSE_MIN_PX = 44;

// ── §9 Radius, border, elevation, glow ─────────────────────────────────────

export const RADIUS_SCALE = {
  'radius-xs': 2,
  'radius-sm': 4,
  'radius-md': 6,
  'radius-lg': 8,
  'radius-xl': 12,
  'radius-2xl': 16,
  'radius-full': 9999,
} as const;

export type RadiusTokenName = keyof typeof RADIUS_SCALE;

/** §9.2 — one border weight. The two exceptions are indicators, not borders. */
export const BORDER_WIDTH_PX = 1;
export const INDICATOR_TOKENS = {
  'indicator-rail-w': '2px',
  'indicator-focus-w': '2px',
} as const;

/**
 * §9.3 — elevation is surface lightness first, shadow only when floating.
 *
 * `e0`–`e2` carry **no shadow**. "A shadow on flat content is the single
 * fastest way to look like a template (PD-04)."
 */
export interface Elevation {
  readonly surface: string | null;
  readonly border: string | null;
  readonly shadow: string | null;
  readonly scrim: boolean;
  readonly appliedTo: string;
}

export const ELEVATIONS: Readonly<Record<string, Elevation>> = {
  e0: { surface: 'bg-base', border: null, shadow: null, scrim: false, appliedTo: 'Page background' },
  e1: { surface: 'surface-1', border: 'border-subtle', shadow: null, scrim: false, appliedTo: 'Rail, topbar, page panels' },
  e2: { surface: 'surface-2', border: 'border-subtle', shadow: null, scrim: false, appliedTo: 'Cards, inputs, table header' },
  e3: { surface: 'surface-3', border: 'border-default', shadow: 'shadow-3', scrim: false, appliedTo: 'Tooltip, popover, dropdown' },
  e4: { surface: 'surface-4', border: 'border-default', shadow: 'shadow-4', scrim: false, appliedTo: 'Drawer, dialog, command palette' },
  e5: { surface: 'surface-4', border: 'border-strong', shadow: 'shadow-4', scrim: true, appliedTo: 'Destructive confirmation' },
};

/** Elevation levels that must never carry a shadow (P18.05 AC-3). */
export const FLAT_ELEVATIONS = ['e0', 'e1', 'e2'] as const;

export const SHADOW_TOKENS = {
  'shadow-3': '0 6px 20px -6px rgba(0,0,0,.55), 0 1px 2px rgba(0,0,0,.4)',
  'shadow-4': '0 24px 64px -16px rgba(0,0,0,.70), 0 2px 8px rgba(0,0,0,.5)',
} as const;

/** §9.4 — four sanctioned glows. Any fifth is a defect. */
export const GLOW_TOKENS = {
  'glow-focus': '0 0 0 2px var(--vyra-bg-base), 0 0 0 4px var(--vyra-lime-400)',
  'glow-accent': '0 0 24px -8px rgba(178,238,47,.55)',
  'glow-live': '0 0 0 3px rgba(178,238,47,.14)',
  'glow-danger': '0 0 0 3px rgba(244,81,78,.18)',
} as const;
export type GlowTokenName = keyof typeof GLOW_TOKENS;

/** The only animated glow, capped at one per viewport region. */
export const ANIMATED_GLOW: GlowTokenName = 'glow-live';

/** §16.7 — the modal scrim. A design value, so it lives with the tokens. */
export const SCRIM_COLOUR = 'rgba(4,5,6,.72)';

/** §9.5 — backdrop blur, exactly two call sites, capped at 8px. */
export const BLUR_MAX_PX = 8;
export const SANCTIONED_BLUR_SITES = ['modal-scrim', 'media-control-scrim'] as const;

/** §5.6 — gradients, exactly two. Everywhere else a gradient is a defect. */
export const SANCTIONED_GRADIENTS = {
  'gradient-area-fill': 'linear-gradient(to bottom, rgba(178,238,47,0.14), rgba(178,238,47,0))',
  'gradient-media-scrim': 'linear-gradient(to bottom, rgba(5,6,7,0), rgba(5,6,7,0.85))',
} as const;

// ── §10 Motion ─────────────────────────────────────────────────────────────

/** §10.1 — six durations. Nothing exceeds 480ms except indeterminate progress. */
export const DURATION_TOKENS = {
  'dur-instant': 80,
  'dur-fast': 120,
  'dur-base': 180,
  'dur-slow': 240,
  'dur-slower': 320,
  'dur-slowest': 480,
} as const;
export type DurationTokenName = keyof typeof DURATION_TOKENS;

export const MAX_DURATION_MS = 480;

/** §10.2 — four easings. */
export const EASING_TOKENS = {
  'ease-enter': 'cubic-bezier(0.16, 1, 0.3, 1)',
  'ease-exit': 'cubic-bezier(0.4, 0, 1, 1)',
  'ease-move': 'cubic-bezier(0.4, 0, 0.2, 1)',
  'ease-drop': 'cubic-bezier(0.34, 1.56, 0.64, 1)',
} as const;
export type EasingTokenName = keyof typeof EASING_TOKENS;

/** enter/exit/move/drop map to their prescribed easing (P18.06 AC-1). */
export const MOTION_INTENT_EASING = {
  enter: 'ease-enter',
  exit: 'ease-exit',
  move: 'ease-move',
  drop: 'ease-drop',
} as const;

/**
 * §10.3 — only `transform` and `opacity` are animatable.
 *
 * Everything else either forces layout (height, width, top, left) or forces
 * paint on a large surface (box-shadow, filter, background-position), which is
 * how a UI starts dropping frames on a mid-range laptop.
 */
export const ANIMATABLE_PROPERTIES = ['transform', 'opacity'] as const;
export const FORBIDDEN_ANIMATED_PROPERTIES = [
  'height', 'width', 'top', 'left', 'right', 'bottom',
  'box-shadow', 'filter', 'background-position', 'margin', 'padding',
] as const;

/** §10.5 — the eight motion patterns. */
export const MOTION_PATTERNS = [
  'reveal', 'drawer', 'dialog', 'state-change',
  'value-change', 'live', 'drag', 'list-reflow',
] as const;
export type MotionPattern = (typeof MOTION_PATTERNS)[number];

/** List reflow is capped; beyond this it disables rather than thrashing. */
export const LIST_REFLOW_MAX_ROWS = 24;

/** §10.4 — the reduced-motion contract. */
export const REDUCED_MOTION_DURATION_MS = 1;

/** The only indicators permitted an infinite animation (P18.06 AC-5). */
export const SANCTIONED_INFINITE_ANIMATIONS = ['glow-live', 'indeterminate-progress'] as const;
