/**
 * Pre-auth palette and chrome — §31.1 (the login / MFA surfaces).
 *
 * A dedicated token layer, deliberately separate from `semantics.ts`, for the
 * same reason `viz.ts` is: these are not surface/text/border *roles* that the
 * light theme remaps in §4.6. The pre-auth screens are **fixed dark** — they
 * render before there is a session, so before there is a stored theme choice,
 * and the approved composition only exists in dark. Because nothing here
 * appears in `LIGHT_THEME_OVERRIDES` and nothing here aliases a themed
 * semantic token, `[data-theme="light"]` cannot reach it: the login screen
 * stays dark when Portal/Studio/Control later offer light, without either
 * side needing to know about the other.
 *
 * **Every value below is sampled from the approved reference**, not chosen.
 * The ground is blue-leaning carbon (blue channel above green at every step),
 * which is what separates the approved composition from the green-cast version
 * that preceded it; the accent is a warm, slightly yellow green rather than
 * the product's lime. Both are measurements, so neither should be "tidied"
 * toward the themed ramp without re-measuring the reference.
 *
 * This is a token source file (`token-lint.mjs`), so it is the one place these
 * values are named directly. A screen consumes `var(--vyra-auth-*)` only.
 */

/**
 * Surfaces. Sampled from the reference: the page ground runs #05090E-#090D14,
 * and the card is a vertical gradient from #171B20 down to #0C1114, sitting in
 * a slightly lifted pool of light (#11161A just outside its edge).
 */
export const AUTH_SURFACE_TOKENS = {
  'auth-bg': '#06090E',
  'auth-bg-left': '#080D14',
  'auth-bg-right': '#070A0F',
  'auth-surface': '#171B20',
  'auth-surface-deep': '#0C1114',
  'auth-input-bg': '#1C2024',
} as const;

/** Borders. One weight (§9.2). The card's own edge samples at #1E2327. */
export const AUTH_BORDER_TOKENS = {
  'auth-border': 'rgba(255,255,255,0.07)',
  'auth-border-strong': 'rgba(255,255,255,0.14)',
  'auth-input-border': 'rgba(255,255,255,0.08)',
  'auth-panel-border': 'rgba(255,255,255,0.09)',
} as const;

/**
 * Text. The reference sets headings, labels and benefit titles in pure white —
 * not an off-white — and steps down through three neutral greys.
 */
export const AUTH_TEXT_TOKENS = {
  'auth-text': '#FFFFFF',
  'auth-text-muted': '#AAADB2',
  'auth-text-soft': '#99A1A5',
  'auth-text-subtle': '#898E92',
  /**
   * The CTA label. White, as the reference sets it (sampled #F3FEF6).
   *
   * An owner decision recorded rather than re-argued: white over `auth-accent`
   * measures ~3.2:1, which clears §5.5's 3:1 minimum for display text, icons
   * and control boundaries but sits under the 4.5:1 asked of body text. The
   * approved reference is the authority for this screen and the trade was
   * accepted explicitly. `auth-tokens.test.ts` asserts the measured ratio so
   * it stays visible in CI instead of becoming folklore.
   */
  'auth-on-accent': '#FFFFFF',
} as const;

/**
 * Accent. Sampled green, warmer and yellower than the product's lime ramp:
 * the fill is a left-to-right gradient #5CA64A -> #498D44, and accent *text*
 * (the "Escale." clause, links, benefit glyphs, the mark) sits at #74C45B.
 */
export const AUTH_ACCENT_TOKENS = {
  'auth-accent': '#55A04A',
  'auth-accent-from': '#5CA64A',
  'auth-accent-to': '#498D44',
  'auth-accent-hover': '#63B152',
  'auth-accent-pressed': '#43823C',
  'auth-accent-text': '#74C45B',
  'auth-accent-muted': 'rgba(116,196,91,0.12)',
} as const;

/**
 * The login error surface. Its own values rather than the themed
 * `status-danger-*`: those are remapped by §4.6, and a light remap repainting
 * one region inside a card that is fixed dark is exactly the drift this layer
 * exists to prevent.
 */
export const AUTH_DANGER_TOKENS = {
  'auth-danger-surface': 'rgba(244,81,78,0.12)',
  'auth-danger-border': 'rgba(244,81,78,0.45)',
  'auth-danger-text': '#F8908E',
} as const;

/**
 * Ambient light. §9.4 caps glow to four sanctioned triggers in the product;
 * these are not that glow — they are the backdrop's own light sources (the
 * pool the card sits in, the green rim down its edges, the bloom behind the
 * artwork) and they never attach to a control.
 */
export const AUTH_LIGHT_TOKENS = {
  'auth-focus': '#74C45B',
  'auth-halo': 'rgba(120,140,160,0.10)',
  'auth-glow': 'rgba(116,196,91,0.13)',
  'auth-glow-strong': 'rgba(116,196,91,0.34)',
  'auth-glow-faint': 'rgba(116,196,91,0.05)',
} as const;

/**
 * Chrome dimensions — §31.1's pre-auth composition, measured from the
 * reference at 1672x941 and expressed for the 1648x960 golden viewport.
 *
 * Not §7.1 spacing (none of these is a margin, padding or gap): they are the
 * fixed sizes of the pre-auth furniture, in the same sense as `SHELL_CHROME_PX`
 * in `css.ts`. Tokenised so `components.css` never re-guesses them, and so the
 * one place they can be re-tuned against the reference is this file.
 */
export const AUTH_CHROME_PX = {
  /** Card: 656x795 at x=897 in a 1672-wide reference (padding 93/96, radius ~30). */
  'auth-panel-max': 647,
  'auth-panel-radius': 30,
  'auth-panel-pad-x': 90,
  'auth-panel-pad-top': 77,
  'auth-panel-pad-bottom': 56,
  /** Controls: inputs measure 50-52 tall, the CTA 54, on a 100px field pitch. */
  'auth-input-h': 52,
  'auth-cta-h': 54,
  'auth-field-pitch': 100,
  /** Type sizes the §6.2 scale does not carry. */
  'auth-headline-size': 44,
  'auth-headline-line': 52,
  'auth-title-size': 38,
  /** The lockup: mark 39x36 + 14 gap + wordmark at 30 in the story column... */
  'auth-logo-mark-h': 36,
  'auth-logo-word-size': 30,
  /** ...and a step larger inside the card (mark 44x38, wordmark 33). */
  'auth-panel-logo-mark-h': 38,
  'auth-panel-logo-word-size': 33,
  /** Measures: the headline runs to ~343px, the benefit body wraps at ~180. */
  'auth-story-max': 390,
  'auth-story-max-md': 320,
  'auth-benefit-max': 185,
  'auth-benefit-icon': 28,
  /**
   * Rhythm the §7.1 spacing scale cannot express. Each is a measured gap in
   * the reference rather than a chosen step: the drop from the lockup to the
   * headline, the drop into the benefit stack, the accent filament's width,
   * the inset that clears an input's leading glyph, the band the reference
   * reserves for its "remember me" row, and the column gutter.
   */
  'auth-headline-gap': 112,
  'auth-benefits-gap': 56,
  'auth-rule-w': 130,
  'auth-input-pad': 52,
  'auth-action-gap': 84,
  'auth-gutter': 60,
  /**
   * The artwork's golden placement. Below 1648 the crop stops scaling with the
   * column and holds these values instead: the copy beside it is set at fixed
   * sizes, so a purely proportional artwork keeps closing the gap until it
   * runs under the subheadline. Pinned, the composition is simply cropped
   * further at the column edge — which is what the reference does anyway.
   */
  'auth-hero-left': 335,
  'auth-hero-w': 491,
} as const;

/** Every pre-auth colour token, in render order. */
export const AUTH_TOKENS = {
  ...AUTH_SURFACE_TOKENS,
  ...AUTH_BORDER_TOKENS,
  ...AUTH_TEXT_TOKENS,
  ...AUTH_ACCENT_TOKENS,
  ...AUTH_DANGER_TOKENS,
  ...AUTH_LIGHT_TOKENS,
} as const;

export type AuthTokenName = keyof typeof AUTH_TOKENS;
export type AuthChromeName = keyof typeof AUTH_CHROME_PX;

export const isAuthToken = (name: string): name is AuthTokenName =>
  Object.hasOwn(AUTH_TOKENS, name);
