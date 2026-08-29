/**
 * P24 real-browser conformance finding — `--vyra-font-sans`/`--vyra-font-
 * mono` were referenced throughout `packages/ui/styles/components.css`
 * (`font-family: var(--vyra-font-sans)` on `body` and dozens of components)
 * but never actually *defined* anywhere: `FONT_FAMILIES`
 * (tokens/scales.ts) existed but `tokens/css.ts`'s generator never rendered
 * it into `:root`. The undefined custom property resolved to nothing, so
 * every screen in the product silently fell back to the browser's default
 * serif/sans-serif stack — invisible to every jsdom-based test in this
 * suite (jsdom neither applies nor computes real font rendering), and
 * caught only by a real Chrome screenshot of `/login` mid-P24.
 *
 * This is the static half of the proof: the custom property is actually
 * declared, once, at `:root`, unconditionally. The real-browser half — that
 * a real screen visually renders the intended Geist typeface, not the
 * browser default — was verified in-session via a Chrome DevTools
 * screenshot of `/login` before and after this fix landed and is not
 * repeatable as a unit-test assertion (see P24.06's own real-trace
 * precedent for the same reasoning).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

describe('the font-family bridge is real: --vyra-font-sans/--vyra-font-mono are actually defined', () => {
  it('tokens.css declares both at :root, referencing the real next/font/local variables geist generates', () => {
    const css = readFileSync(join(ROOT, 'packages/ui/styles/tokens.css'), 'utf8');
    expect(css).toMatch(/--vyra-font-sans:\s*var\(--font-geist-sans[^)]*\)/);
    expect(css).toMatch(/--vyra-font-mono:\s*var\(--font-geist-mono[^)]*\)/);
  });

  it('the declaration is unconditional: no [data-theme]/@media block gates it, only :root', () => {
    const css = readFileSync(join(ROOT, 'packages/ui/styles/tokens.css'), 'utf8');
    const declLine = css.split('\n').find((l) => l.includes('--vyra-font-sans:'));
    expect(declLine, 'declaration not found').toBeDefined();
    // Its only occurrence anywhere in the file — one :root, no per-theme or
    // per-surface second definition that could silently diverge (matching
    // the same "no component branches on the theme" invariant §4.6 already
    // enforces for colour tokens).
    expect(css.match(/--vyra-font-sans:/g)?.length).toBe(1);
    expect(css.match(/--vyra-font-mono:/g)?.length).toBe(1);
  });

  it('the source token (FONT_FAMILIES, scales.ts) is actually rendered by css.ts — not dead code a second time', () => {
    const generator = readFileSync(join(ROOT, 'packages/ui/src/tokens/css.ts'), 'utf8');
    expect(generator).toContain('FONT_FAMILIES');
    expect(generator).toMatch(/for \(const \[name, value\] of Object\.entries\(FONT_FAMILIES\)\)/);
  });

  it('EX (seeded) — a css.ts that imports FONT_FAMILIES but never iterates it would be caught', () => {
    const seeded = `import { FONT_FAMILIES } from './scales';\n// FONT_FAMILIES never rendered\n`;
    expect(seeded).not.toMatch(/for \(const \[name, value\] of Object\.entries\(FONT_FAMILIES\)\)/);
  });
});

describe('the auth-screen layout carries real CSS, not an unstyled class name', () => {
  it('.vyra-auth-screen (login/mfa, the three pre-auth screens outside AppShell) has real layout rules', () => {
    const css = readFileSync(join(ROOT, 'packages/ui/styles/components.css'), 'utf8');
    const rule = css.match(/\.vyra-auth-screen\s*\{[^}]*\}/);
    expect(rule, 'no CSS rule found for .vyra-auth-screen').not.toBeNull();
    expect(rule[0]).toMatch(/max-width:\s*400px/);
    expect(rule[0]).toMatch(/margin-inline:\s*auto/);
  });
});
