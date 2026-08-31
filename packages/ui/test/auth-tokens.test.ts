import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AUTH_CHROME_PX, AUTH_TOKENS, isAuthToken,
} from '../src/tokens/auth';
import { CONTRAST_MINIMUMS, composite, contrastRatio } from '../src/tokens/contrast';
import { LIGHT_THEME_OVERRIDES } from '../src/tokens/semantics';
import { SPACING_SCALE } from '../src/tokens/scales';

const ROOT = join(__dirname, '../../..');

/**
 * §31.1's pre-auth token layer.
 *
 * The point of the layer is that it is *fixed dark* and *contrast-checked*.
 * Both are asserted rather than assumed: the first because a future light
 * theme is exactly the change that would silently break it, the second
 * because the pre-auth palette is the one place in the system that names its
 * own colours instead of aliasing the themed ramp.
 */
describe('§31.1 — the pre-auth palette is fixed dark', () => {
  it('no pre-auth token is remapped by the §4.6 light theme', () => {
    const remapped = Object.keys(LIGHT_THEME_OVERRIDES).filter((name) => isAuthToken(name));
    expect(remapped, `these pre-auth tokens are theme-remapped: ${remapped.join(', ')}`).toEqual([]);
  });

  it('renders once at :root, never inside a theme block', () => {
    const css = readFileSync(join(ROOT, 'packages/ui/styles/tokens.css'), 'utf8');
    const themed = css.slice(css.indexOf('[data-theme="light"]'));
    const leaked = Object.keys(AUTH_TOKENS).filter((name) => themed.includes(`--vyra-${name}:`));
    expect(leaked, `these leaked into a theme block: ${leaked.join(', ')}`).toEqual([]);

    for (const name of Object.keys(AUTH_TOKENS)) {
      expect(css, `--vyra-${name} is not rendered`).toContain(`--vyra-${name}:`);
    }
  });

  it('the login screen consumes no themed surface/text token', () => {
    // `.vyra-auth-*` rules may only reach for the pre-auth layer, the
    // type/space/radius/motion scales (all theme-independent) — never a
    // themed colour role, which is what a light theme would repaint.
    const css = readFileSync(join(ROOT, 'packages/ui/styles/components.css'), 'utf8');
    const block = css.slice(css.indexOf('§31.1 Pre-auth composition'));
    const themedColour =
      /var\(--vyra-(bg-|surface-|border-|text-|accent-|status-|violet-|viz-)[a-z0-9-]*\)/g;
    expect(block.match(themedColour) ?? []).toEqual([]);
  });
});

describe('§5.5 — the pre-auth palette meets the contrast minimums', () => {
  const on = (fg: string, bg: string) => contrastRatio(composite(AUTH_TOKENS[fg as never], AUTH_TOKENS[bg as never]), AUTH_TOKENS[bg as never]);

  it.each([
    ['auth-text', 'auth-bg'],
    ['auth-text', 'auth-surface'],
    ['auth-text', 'auth-input-bg'],
    ['auth-text-muted', 'auth-bg'],
    ['auth-text-muted', 'auth-surface'],
    ['auth-text-subtle', 'auth-bg'],
    ['auth-text-subtle', 'auth-surface'],
    ['auth-text-soft', 'auth-bg'],
    ['auth-text-soft', 'auth-surface'],
    ['auth-accent-text', 'auth-bg'],
    ['auth-accent-text', 'auth-surface'],
    ['auth-danger-text', 'auth-surface'],
  ])('%s over %s clears 4.5:1', (fg, bg) => {
    expect(on(fg, bg)).toBeGreaterThanOrEqual(CONTRAST_MINIMUMS.bodyText);
  });

  it('the CTA label is the reference white, and its measured ratio is recorded', () => {
    // §31.1 sets the CTA label in white (the reference samples #F3FEF6) and the
    // owner accepted that explicitly over the darker ink an earlier pass used.
    // White over this green measures ~3.2:1: it clears §5.5's 3:1 floor for
    // display text, icons and control boundaries, and sits under the 4.5:1
    // asked of body text. Asserted rather than commented so the trade stays a
    // decision in CI rather than folklore — if the accent is ever re-tuned,
    // this fails and the decision gets made again on purpose.
    const ratio = contrastRatio(AUTH_TOKENS['auth-on-accent'], AUTH_TOKENS['auth-accent']);
    expect(ratio).toBeGreaterThanOrEqual(CONTRAST_MINIMUMS.iconsAndControlBoundaries);
    expect(ratio).toBeLessThan(CONTRAST_MINIMUMS.bodyText);
    expect(Number(ratio.toFixed(1))).toBe(3.2);
  });

  it('the focus ring clears 3:1 against every surface it lands on', () => {
    for (const bg of ['auth-bg', 'auth-surface', 'auth-input-bg'] as const) {
      expect(contrastRatio(AUTH_TOKENS['auth-focus'], AUTH_TOKENS[bg])).toBeGreaterThanOrEqual(
        CONTRAST_MINIMUMS.focusRingAgainstNeighbours,
      );
    }
  });
});

describe('§7.1 — pre-auth chrome is furniture, not spacing', () => {
  it('no chrome dimension duplicates a spacing step', () => {
    // A dimension that happens to equal a spacing step should have *been* that
    // step; the token only earns its place by being off the scale (§31.1).
    const steps = new Set<number>(Object.values(SPACING_SCALE));
    const duplicates = Object.entries(AUTH_CHROME_PX).filter(([, px]) => steps.has(px));
    expect(duplicates.map(([name]) => name)).toEqual([]);
  });
});
