import { INK, LIME, PRIMITIVE_TOKENS, STATUS_PALETTE, VIOLET, VIZ_EXTRA } from './primitives';

/**
 * Data-visualisation palette — §5.4 (P19.01 AC-5).
 *
 * A dedicated token layer, deliberately separate from `semantics.ts`: chart
 * series colours are an **ordered, fixed-assignment** set rather than a
 * surface/text/border role, and §5.4 does not remap them for the light theme
 * the way §4.6 remaps the surface roles. Consumed only by `charts/*` — this
 * is a token source file (`token-lint.mjs`), so it is the one place these
 * values are named directly.
 */

/** §5.4 — ordered. Series *n* always takes `viz-n`; never re-ordered. */
export const VIZ_TOKENS = {
  'viz-1': LIME['lime-400'],
  'viz-2': VIOLET['violet-400'],
  'viz-3': VIZ_EXTRA['viz-cyan-400'],
  'viz-4': STATUS_PALETTE['warning-text'],
  'viz-5': STATUS_PALETTE['info-text'],
  'viz-6': VIZ_EXTRA['viz-pink-400'],
  'viz-7': STATUS_PALETTE['success-text'],
  'viz-8': VIZ_EXTRA['viz-slate-400'],
} as const;

export type VizTokenName = keyof typeof VIZ_TOKENS;
export const VIZ_TOKEN_ORDER: readonly VizTokenName[] = [
  'viz-1', 'viz-2', 'viz-3', 'viz-4', 'viz-5', 'viz-6', 'viz-7', 'viz-8',
];

/** §5.4 — sequential heat (single-metric density, e.g. calendar heat grid). */
export const VIZ_SEQUENTIAL: readonly string[] = [
  PRIMITIVE_TOKENS['carbon-700'],
  VIZ_EXTRA['viz-heat-step-2'],
  LIME['lime-700'],
  LIME['lime-500'],
  LIME['lime-300'],
];

/** §5.4 — diverging (contribution, variance). */
export const VIZ_DIVERGING = {
  negative: STATUS_PALETTE['danger-fill'],
  neutral: STATUS_PALETTE['neutral-fill'],
  positive: LIME['lime-400'],
} as const;

/**
 * §5.4 — platform channels keep a fixed viz assignment so a colour means the
 * same channel on every screen, independent of series order.
 */
export const PLATFORM_CHANNEL_VIZ = {
  instagram: 'viz-6',
  tiktok: 'viz-3',
  youtube: 'viz-4',
  linkedin: 'viz-5',
  facebook: 'viz-2',
} as const satisfies Record<string, VizTokenName>;

/** Text ink used on top of a viz fill (e.g. a heat-grid cell label). */
export const VIZ_ON_FILL_TEXT = INK['ink-100'];
