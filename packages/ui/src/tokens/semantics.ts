import { LIGHT, LIME, PRIMITIVE_TOKENS, VIOLET } from './primitives';

/**
 * Semantic tokens — roles (P18.01 AC-1, AC-2).
 *
 * This is the **only** layer a component may consume (§4.1). Each value is a
 * reference to a primitive, so changing a brand value is a one-line change in
 * `primitives.ts` and never a sweep through components.
 */

/** A semantic token resolves either to a primitive name or to a literal alpha value. */
export interface SemanticToken {
  /** Primitive this role points at, when it is a direct alias. */
  readonly primitive?: keyof typeof PRIMITIVE_TOKENS;
  /**
   * Literal value, used only for the alpha-composited roles §4.3 and §5.1
   * define as `rgba(...)`. There is no primitive for "white at 6%".
   */
  readonly value?: string;
  /** Why this role exists, so a reviewer can tell misuse from intent. */
  readonly use: string;
}

const alias = (primitive: keyof typeof PRIMITIVE_TOKENS, use: string): SemanticToken => ({
  primitive,
  use,
});
const literal = (value: string, use: string): SemanticToken => ({ value, use });

/** §4.2 backgrounds and surfaces. */
export const SURFACE_TOKENS = {
  'bg-base': alias('carbon-900', 'Application background'),
  'bg-sunken': alias('carbon-950', 'Wells, code blocks, video letterbox'),
  'surface-1': alias('carbon-850', 'Topbar, rail, page-level panels'),
  'surface-2': alias('carbon-800', 'Cards, table headers, inputs'),
  'surface-3': alias('carbon-700', 'Hover, selected row, tooltip'),
  'surface-4': alias('carbon-600', 'Popover, dropdown, drawer, dialog'),
  'surface-inverse': alias('carbon-050', 'Rare: on-accent inversions, print'),
} as const;

/** §4.3 borders. One weight only — 1px. A 2px edge is an indicator, not a border. */
export const BORDER_TOKENS = {
  'border-subtle': literal('rgba(255,255,255,0.06)', 'Default separator, card edge'),
  'border-default': literal('rgba(255,255,255,0.10)', 'Input rest, table outer'),
  'border-strong': literal('rgba(255,255,255,0.18)', 'Hover, dragging, emphasis'),
  'border-accent': literal('rgba(178,238,47,0.45)', 'Selected, active, focus companion'),
  'border-danger': literal('rgba(244,81,78,0.50)', 'Invalid input, destructive zone'),
} as const;

/** §4.4 text. */
export const TEXT_TOKENS = {
  'text-primary': alias('ink-100', 'Primary reading text'),
  'text-secondary': alias('ink-300', 'Supporting text'),
  'text-tertiary': alias('ink-500', 'Meta, timestamps'),
  'text-disabled': alias('ink-700', 'Non-text only; never carries information'),
  'text-on-accent': alias('ink-900', 'Text over accent-solid'),
  'text-inverse': alias('ink-950', 'Text over surface-inverse'),
} as const;

/**
 * §4.5 accent roles.
 *
 * The accent budget — at most one `accent-solid` fill per viewport region — is
 * enforced by the lint in `../../../../scripts/fitness/lib/token-lint.mjs`.
 */
export const ACCENT_TOKENS = {
  'accent-solid': alias('lime-400', 'Primary fill, focus ring, active indicator'),
  'accent-hover': alias('lime-500', 'Primary hover'),
  'accent-pressed': alias('lime-600', 'Primary pressed'),
  'accent-text': alias('lime-300', 'Accent text and icons on dark surfaces'),
  'accent-on-fill': alias('lime-100', 'On-accent text over lime-700+ fills'),
  'accent-muted': literal('rgba(178,238,47,0.10)', 'Accent-tinted surface on dark'),
} as const;

/**
 * §4.5 violet budget.
 *
 * Violet is permitted for **exactly four** semantic families and nothing else.
 * They are declared as named roles here rather than left as free use of the
 * violet scale, so "is this a sanctioned violet?" is answerable by name (AC-5).
 */
export const VIOLET_SEMANTIC_FAMILIES = [
  'identity',   // (a) Digital Twin / Voice Clone identity
  'provenance', // (b) AI-assisted or model-derived output provenance
  'series-2',   // (c) the second series in a two-series chart
  'knowledge',  // (d) the knowledge/retrieval domain in Studio
] as const;
export type VioletSemanticFamily = (typeof VIOLET_SEMANTIC_FAMILIES)[number];

export const VIOLET_TOKENS = {
  'violet-identity': alias('violet-300', '(a) Digital Twin / Voice Clone identity'),
  'violet-provenance': alias('violet-400', '(b) AI-assisted / model-derived provenance'),
  'violet-series-2': alias('violet-400', '(c) second categorical series'),
  'violet-knowledge': alias('violet-500', '(d) knowledge / retrieval domain in Studio'),
} as const;

/** §5.1 status palette. Distinct from accent so success is not "primary action". */
export const STATUS_TOKENS = {
  'status-success-text': alias('success-text', 'Success text and icon on dark'),
  'status-success-fill': alias('success-fill', 'Success fill'),
  'status-success-surface': literal('rgba(37,196,137,0.10)', 'Success tinted surface'),
  'status-warning-text': alias('warning-text', 'Warning text and icon on dark'),
  'status-warning-fill': alias('warning-fill', 'Warning fill'),
  'status-warning-surface': literal('rgba(233,164,38,0.10)', 'Warning tinted surface'),
  'status-danger-text': alias('danger-text', 'Danger text and icon on dark'),
  'status-danger-fill': alias('danger-fill', 'Danger fill'),
  'status-danger-surface': literal('rgba(244,81,78,0.10)', 'Danger tinted surface'),
  'status-info-text': alias('info-text', 'Info text and icon on dark'),
  'status-info-fill': alias('info-fill', 'Info fill'),
  'status-info-surface': literal('rgba(62,143,232,0.10)', 'Info tinted surface'),
  'status-neutral-text': alias('neutral-text', 'Neutral text and icon on dark'),
  'status-neutral-fill': alias('neutral-fill', 'Neutral fill'),
  'status-neutral-surface': literal('rgba(169,178,184,0.08)', 'Neutral tinted surface'),
  'status-active-text': alias('lime-300', 'Active text and icon'),
  'status-active-fill': alias('lime-400', 'Active fill'),
  'status-active-surface': literal('rgba(178,238,47,0.10)', 'Active tinted surface'),
  'status-identity-text': alias('violet-300', 'Identity text and icon'),
  'status-identity-fill': alias('violet-500', 'Identity fill'),
  'status-identity-surface': literal('rgba(139,92,246,0.10)', 'Identity tinted surface'),
} as const;

/** Every semantic token. This is the component-facing contract. */
export const SEMANTIC_TOKENS = {
  ...SURFACE_TOKENS,
  ...BORDER_TOKENS,
  ...TEXT_TOKENS,
  ...ACCENT_TOKENS,
  ...VIOLET_TOKENS,
  ...STATUS_TOKENS,
} as const;

export type SemanticTokenName = keyof typeof SEMANTIC_TOKENS;

/**
 * §4.6 — the light theme remap.
 *
 * Only the roles §4.6 tabulates change; every other semantic token keeps its
 * dark value. Light is a remap, not a second design, so no component changes.
 */
export const LIGHT_THEME_OVERRIDES: Partial<Record<SemanticTokenName, SemanticToken>> = {
  'bg-base': alias('light-bg-base', 'Application background (light)'),
  'surface-1': alias('light-surface-1', 'Topbar, rail, page panels (light)'),
  'surface-2': alias('light-surface-2', 'Cards, table headers, inputs (light)'),
  'surface-3': alias('light-surface-3', 'Hover, selected row, tooltip (light)'),
  'surface-4': alias('light-surface-4', 'Popover, dropdown, drawer (light) + shadow-3'),
  'border-subtle': literal('rgba(8,9,10,0.08)', 'Default separator (light)'),
  'border-default': literal('rgba(8,9,10,0.14)', 'Input rest, table outer (light)'),
  // ACR-004: §4.6 omitted this role, so light inherited the dark white-at-18%
  // value and rendered white-on-white (1.00:1) — invisible, and *lower* than
  // `border-default`, so `prefers-contrast: more` erased the border it was
  // supposed to strengthen. 0.45 is the minimum alpha reaching WCAG 1.4.11's
  // 3:1 on every light surface (worst: 3.07 on `surface-3`).
  'border-strong': literal('rgba(8,9,10,0.45)', 'Hover, dragging, emphasis (light)'),
  'text-primary': alias('light-text-primary', 'Primary reading text (light)'),
  'text-secondary': alias('light-text-secondary', 'Supporting text (light)'),
  'text-tertiary': alias('light-text-tertiary', 'Meta, timestamps (light)'),
  // ACR-003: `lime-700` carried no ink to 4.5:1 (white 4.43, ink-900 4.42), so
  // the fill itself moves one step to `lime-800` and keeps white on top.
  'accent-solid': alias('lime-800', 'Accent on light theme fills'),
  'text-on-accent': alias('light-text-on-accent', 'Text over accent-solid (light)'),
  'accent-text': alias('lime-800', 'Accent text and icons on light surfaces'),
  // ACR-003 — status ink re-tuned for dark-on-light. Same roles, no new ones.
  'status-success-text': alias('light-status-success-text', 'Success text and icon (light)'),
  'status-warning-text': alias('light-status-warning-text', 'Warning text and icon (light)'),
  'status-danger-text': alias('light-status-danger-text', 'Danger text and icon (light)'),
  'status-info-text': alias('light-status-info-text', 'Info text and icon (light)'),
  'status-neutral-text': alias('light-status-neutral-text', 'Neutral text and icon (light)'),
  'status-active-text': alias('lime-800', 'Active text and icon (light)'),
  'status-identity-text': alias('violet-700', 'Identity text and icon (light)'),
};

/** Resolve a semantic token to a concrete CSS value for a theme. */
export function resolveSemantic(
  name: SemanticTokenName,
  theme: 'dark' | 'light' = 'dark',
): string {
  const token =
    theme === 'light' && LIGHT_THEME_OVERRIDES[name]
      ? LIGHT_THEME_OVERRIDES[name]!
      : SEMANTIC_TOKENS[name];

  if (token.value !== undefined) return token.value;
  return PRIMITIVE_TOKENS[token.primitive!];
}

/** Guards used by the token lint and by tests. */
export const isSemanticToken = (name: string): name is SemanticTokenName =>
  Object.hasOwn(SEMANTIC_TOKENS, name);
export const isPrimitiveToken = (name: string): boolean => Object.hasOwn(PRIMITIVE_TOKENS, name);

/** Sanity: the violet roles use only the violet scale. */
export const VIOLET_SCALE_NAMES = Object.keys(VIOLET);
export const LIME_SCALE_NAMES = Object.keys(LIME);
export const LIGHT_PRIMITIVE_NAMES = Object.keys(LIGHT);
