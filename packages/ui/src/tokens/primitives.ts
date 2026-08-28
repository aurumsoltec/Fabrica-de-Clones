/**
 * Primitive tokens — raw values (P18.01 AC-1, AC-2).
 *
 * Transcribed from `VYRA_PRODUCT_EXPERIENCE.md` §4.2–§4.5 and §5.1. These are
 * the only place a literal colour is permitted in the repository.
 *
 * **Components must never reference these.** §4.1: "A component that references
 * a primitive token directly is a defect and is caught by the token lint."
 * Components consume the semantic layer in `./semantics`.
 */

/** §4.2 — foundation, carbon. Dark is canonical; light is a remap (§4.6). */
export const CARBON = {
  'carbon-950': '#050607',
  'carbon-900': '#08090A',
  'carbon-850': '#0E1012',
  'carbon-800': '#15181A',
  'carbon-700': '#1C2023',
  'carbon-600': '#24282C',
  'carbon-050': '#F2F5F6',
} as const;

/** §4.5 — lime / acid green, the primary accent. */
export const LIME = {
  'lime-100': '#EAFCC4',
  'lime-200': '#D8F994',
  'lime-300': '#C4F55B',
  'lime-400': '#B2EE2F',
  'lime-500': '#9BD41C',
  'lime-600': '#7FAF14',
  'lime-700': '#5F830F',
  // ACR-003: the light theme needs one lime step darker than `lime-700` before
  // any ink reaches 4.5:1 over it (white tops out at 4.43 on lime-700). This
  // fills the gap the scale already left at 800 and serves three light roles:
  // `accent-solid`, `accent-text` and `status-active-text`.
  'lime-800': '#557510',
  'lime-900': '#2E400B',
} as const;

/** §4.5 — violet, the controlled secondary accent. */
export const VIOLET = {
  'violet-300': '#C6B8FD',
  'violet-400': '#A78BFA',
  'violet-500': '#8B5CF6',
  'violet-700': '#6D28D9',
} as const;

/** §4.4 — text ink. */
export const INK = {
  'ink-100': '#F3F6F7',
  'ink-300': '#A9B2B8',
  'ink-500': '#727C83',
  'ink-700': '#4B5359',
  'ink-900': '#0A0D04',
  'ink-950': '#0E1012',
} as const;

/** §5.1 — status palette, deliberately distinct from the lime accent. */
export const STATUS_PALETTE = {
  'success-text': '#4FDCA0',
  'success-fill': '#25C489',
  'warning-text': '#F7C465',
  'warning-fill': '#E9A426',
  'danger-text': '#FF7A78',
  'danger-fill': '#F4514E',
  'info-text': '#7FC0FF',
  'info-fill': '#3E8FE8',
  'neutral-text': '#A9B2B8',
  'neutral-fill': '#5A6167',
} as const;

/**
 * §5.4 — the four data-visualisation hues with no home elsewhere in the
 * palette. `viz-1`, `viz-2`, `viz-4`, `viz-5` and `viz-7` reuse existing
 * primitives (`lime-400`, `violet-400`, `warning-text`, `info-text`,
 * `success-text`) — see `tokens/viz.ts`, which is the only place these four
 * are referenced.
 */
export const VIZ_EXTRA = {
  'viz-cyan-400': '#4FD1E8',
  'viz-pink-400': '#F472B6',
  'viz-slate-400': '#94A3B8',
  /** §5.4 sequential heat, step 2 — the only step not already a named primitive. */
  'viz-heat-step-2': '#33450E',
} as const;

/** §4.6 — light-theme foundation values. */
export const LIGHT = {
  'light-bg-base': '#F7F8F8',
  'light-surface-1': '#FFFFFF',
  'light-surface-2': '#F1F3F3',
  'light-surface-3': '#E7EAEA',
  'light-surface-4': '#FFFFFF',
  'light-text-primary': '#0E1012',
  'light-text-secondary': '#4B5359',
  'light-text-tertiary': '#6B747A',
  'light-text-on-accent': '#FFFFFF',
  /**
   * ACR-003 — light-theme status ink.
   *
   * The dark status palette is tuned for light-on-dark and inverts to 1.7–2.4:1
   * on white. These are the same five hues re-tuned for dark-on-light at the
   * §5.5 4.5:1 body-text line over both `surface-1` and `surface-2`; hue and
   * family identity are preserved, only luminosity moves. `status-active-text`
   * uses `lime-800` and `status-identity-text` reuses the existing `violet-700`,
   * so no new hue enters the palette.
   */
  'light-status-success-text': '#197E53',
  'light-status-warning-text': '#976508',
  'light-status-danger-text': '#E00300',
  'light-status-info-text': '#006DD7',
  'light-status-neutral-text': '#647179',
} as const;

/** Every primitive, flattened. The generator emits exactly these. */
export const PRIMITIVE_TOKENS = {
  ...CARBON,
  ...LIME,
  ...VIOLET,
  ...INK,
  ...STATUS_PALETTE,
  ...VIZ_EXTRA,
  ...LIGHT,
} as const;

export type PrimitiveTokenName = keyof typeof PRIMITIVE_TOKENS;
