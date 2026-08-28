import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, cpSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { PRIMITIVE_TOKENS } from '../src/tokens/primitives';
import {
  ACCENT_TOKENS,
  BORDER_TOKENS,
  LIGHT_THEME_OVERRIDES,
  SEMANTIC_TOKENS,
  STATUS_TOKENS,
  SURFACE_TOKENS,
  TEXT_TOKENS,
  VIOLET_SEMANTIC_FAMILIES,
  VIOLET_TOKENS,
  isPrimitiveToken,
  isSemanticToken,
  resolveSemantic,
  type SemanticTokenName,
} from '../src/tokens/semantics';
import { SEMANTIC_CSS_VARS, cssVarName, renderTokenCss } from '../src/tokens/css';
import { vyraTailwindPreset } from '../src/tokens/tailwind-preset';
import { analyzeTokens } from '../../../scripts/fitness/lib/token-lint.mjs';

/**
 * P18.01 verification gate.
 *
 * Every value here is checked against `VYRA_PRODUCT_EXPERIENCE.md` §4/§5 rather
 * than against itself: the document is the authority, and a token test that
 * only compares the code to the code proves nothing.
 */

const ROOT = process.cwd();
const temporary: string[] = [];
afterEach(() => {
  while (temporary.length) rmSync(temporary.pop()!, { recursive: true, force: true });
});

describe('AC-1 — two distinguishable layers, generated from one source', () => {
  it('primitives hold raw values, semantics hold roles', () => {
    expect(PRIMITIVE_TOKENS['lime-400']).toBe('#B2EE2F');
    expect(SEMANTIC_TOKENS['accent-solid'].primitive).toBe('lime-400');
    expect(SEMANTIC_TOKENS['accent-solid'].value).toBeUndefined();
  });

  it('the two layers are distinguishable by name', () => {
    expect(isPrimitiveToken('lime-400')).toBe(true);
    expect(isSemanticToken('lime-400')).toBe(false);
    expect(isSemanticToken('accent-solid')).toBe(true);
    expect(isPrimitiveToken('accent-solid')).toBe(false);
  });

  it('the committed CSS is byte-identical to a regeneration', () => {
    const committed = readFileSync(join(ROOT, 'packages/ui/styles/tokens.css'), 'utf8');
    expect(committed).toBe(renderTokenCss());
  });

  it('regeneration is deterministic', () => {
    expect(renderTokenCss()).toBe(renderTokenCss());
  });

  it('every semantic token appears in both the CSS and the typed object', () => {
    const css = renderTokenCss();
    for (const name of Object.keys(SEMANTIC_TOKENS) as SemanticTokenName[]) {
      expect(css, `${name} missing from CSS`).toContain(`${cssVarName(name)}:`);
      expect(SEMANTIC_CSS_VARS[name]).toBe(`var(--vyra-${name})`);
    }
  });

  it('follows the §4.1 naming convention', () => {
    for (const name of Object.keys(SEMANTIC_TOKENS)) {
      expect(cssVarName(name)).toMatch(/^--vyra-[a-z0-9-]+$/);
    }
  });
});

describe('AC-2 — the complete token set of §4 and §5 exists', () => {
  it('§4.2 surfaces, verbatim', () => {
    expect(resolveSemantic('bg-base')).toBe('#08090A');
    expect(resolveSemantic('bg-sunken')).toBe('#050607');
    expect(resolveSemantic('surface-1')).toBe('#0E1012');
    expect(resolveSemantic('surface-2')).toBe('#15181A');
    expect(resolveSemantic('surface-3')).toBe('#1C2023');
    expect(resolveSemantic('surface-4')).toBe('#24282C');
    expect(resolveSemantic('surface-inverse')).toBe('#F2F5F6');
    expect(Object.keys(SURFACE_TOKENS)).toHaveLength(7);
  });

  it('§4.3 borders, verbatim, all five', () => {
    expect(resolveSemantic('border-subtle')).toBe('rgba(255,255,255,0.06)');
    expect(resolveSemantic('border-default')).toBe('rgba(255,255,255,0.10)');
    expect(resolveSemantic('border-strong')).toBe('rgba(255,255,255,0.18)');
    expect(resolveSemantic('border-accent')).toBe('rgba(178,238,47,0.45)');
    expect(resolveSemantic('border-danger')).toBe('rgba(244,81,78,0.50)');
    expect(Object.keys(BORDER_TOKENS)).toHaveLength(5);
  });

  it('§4.4 text, verbatim, all six', () => {
    expect(resolveSemantic('text-primary')).toBe('#F3F6F7');
    expect(resolveSemantic('text-secondary')).toBe('#A9B2B8');
    expect(resolveSemantic('text-tertiary')).toBe('#727C83');
    expect(resolveSemantic('text-disabled')).toBe('#4B5359');
    expect(resolveSemantic('text-on-accent')).toBe('#0A0D04');
    expect(resolveSemantic('text-inverse')).toBe('#0E1012');
    expect(Object.keys(TEXT_TOKENS)).toHaveLength(6);
  });

  it('§4.5 the full lime scale, verbatim', () => {
    expect(PRIMITIVE_TOKENS['lime-100']).toBe('#EAFCC4');
    expect(PRIMITIVE_TOKENS['lime-200']).toBe('#D8F994');
    expect(PRIMITIVE_TOKENS['lime-300']).toBe('#C4F55B');
    expect(PRIMITIVE_TOKENS['lime-400']).toBe('#B2EE2F');
    expect(PRIMITIVE_TOKENS['lime-500']).toBe('#9BD41C');
    expect(PRIMITIVE_TOKENS['lime-600']).toBe('#7FAF14');
    expect(PRIMITIVE_TOKENS['lime-700']).toBe('#5F830F');
    expect(PRIMITIVE_TOKENS['lime-900']).toBe('#2E400B');
  });

  it('§4.5 the full violet scale, verbatim', () => {
    expect(PRIMITIVE_TOKENS['violet-300']).toBe('#C6B8FD');
    expect(PRIMITIVE_TOKENS['violet-400']).toBe('#A78BFA');
    expect(PRIMITIVE_TOKENS['violet-500']).toBe('#8B5CF6');
    expect(PRIMITIVE_TOKENS['violet-700']).toBe('#6D28D9');
  });

  it('§4.5 accent roles map to the right steps', () => {
    expect(resolveSemantic('accent-solid')).toBe('#B2EE2F');
    expect(resolveSemantic('accent-hover')).toBe('#9BD41C');
    expect(resolveSemantic('accent-pressed')).toBe('#7FAF14');
    expect(resolveSemantic('accent-text')).toBe('#C4F55B');
    expect(Object.keys(ACCENT_TOKENS).length).toBeGreaterThanOrEqual(5);
  });

  it('§5.1 the status palette, all seven roles', () => {
    expect(resolveSemantic('status-success-text')).toBe('#4FDCA0');
    expect(resolveSemantic('status-warning-fill')).toBe('#E9A426');
    expect(resolveSemantic('status-danger-text')).toBe('#FF7A78');
    expect(resolveSemantic('status-info-fill')).toBe('#3E8FE8');
    expect(resolveSemantic('status-neutral-fill')).toBe('#5A6167');
    expect(resolveSemantic('status-active-fill')).toBe('#B2EE2F');
    expect(resolveSemantic('status-identity-fill')).toBe('#8B5CF6');
    expect(Object.keys(STATUS_TOKENS)).toHaveLength(21);
  });

  it('status is distinct from accent — success is not "primary action" (§5.1)', () => {
    expect(resolveSemantic('status-success-fill')).not.toBe(resolveSemantic('accent-solid'));
  });
});

describe('§4.6 — light is a remap, not a second design', () => {
  it.each([
    ['bg-base', '#F7F8F8'],
    ['surface-1', '#FFFFFF'],
    ['surface-2', '#F1F3F3'],
    ['surface-3', '#E7EAEA'],
    ['text-primary', '#0E1012'],
    ['text-secondary', '#4B5359'],
    ['text-tertiary', '#6B747A'],
    // ACR-003: moved lime-700 -> lime-800. No ink reached 4.5:1 over lime-700
    // (white 4.43), so the fill itself had to darken for `text-on-accent` to
    // clear the §5.5 body-text line. Now 5.33:1 with white.
    ['accent-solid', '#557510'],
    ['text-on-accent', '#FFFFFF'],
  ])('%s remaps to %s in light', (name, expected) => {
    expect(resolveSemantic(name as SemanticTokenName, 'light')).toBe(expected);
  });

  it('a role with no override keeps its dark value', () => {
    expect(resolveSemantic('surface-inverse', 'light')).toBe(resolveSemantic('surface-inverse'));
  });

  it('overrides only roles §4.6 tabulates', () => {
    for (const name of Object.keys(LIGHT_THEME_OVERRIDES)) {
      expect(isSemanticToken(name)).toBe(true);
    }
  });

  it('emits a prefers-color-scheme fallback and an explicit data-theme hook', () => {
    const css = renderTokenCss();
    expect(css).toContain('[data-theme="light"]');
    expect(css).toContain('@media (prefers-color-scheme: light)');
  });
});

describe('AC-3 — the Tailwind preset removes the default scales', () => {
  it('replaces the colour palette entirely', () => {
    const colors = vyraTailwindPreset.theme.colors as Record<string, string>;
    for (const banned of ['red', 'blue', 'slate', 'zinc', 'emerald', 'indigo']) {
      expect(colors, `Tailwind's ${banned} must not exist`).not.toHaveProperty(banned);
    }
  });

  it('exposes every semantic token as a utility', () => {
    const colors = vyraTailwindPreset.theme.colors as Record<string, string>;
    for (const name of Object.keys(SEMANTIC_TOKENS)) {
      expect(colors[name]).toBe(`var(--vyra-${name})`);
    }
  });

  it('replaces spacing, radius and shadow scales', () => {
    expect(vyraTailwindPreset.theme.spacing).not.toHaveProperty('96rem');
    expect(Object.keys(vyraTailwindPreset.theme.borderRadius).sort()).toEqual(
      ['full', 'lg', 'md', 'none', 'sm'],
    );
    // Numeric-like keys sort first in JS object key order, so compare as sets.
    // §9.3 defines exactly two composited shadows (e3, e4); e0-e2 float on
    // surface lightness alone and carry none (P15.01 fix — the preset
    // previously carried an unpopulated 1/2/3 placeholder index).
    expect(Object.keys(vyraTailwindPreset.theme.boxShadow).sort()).toEqual(['3', '4', 'none']);
  });

  it('§4.3 — one border weight only', () => {
    expect(vyraTailwindPreset.theme.borderWidth).toEqual({ 0: '0px', DEFAULT: '1px' });
  });
});

describe('AC-4 / AC-5 — the token lint', () => {
  const seed = (files: Record<string, string>) => {
    const root = mkdtempSync(join(tmpdir(), 'vyra-tokens-'));
    temporary.push(root);
    // The lint derives primitive names from the real token source.
    mkdirSync(join(root, 'packages/ui/src/tokens'), { recursive: true });
    // The lint derives both the primitive names and the spacing scale from the
    // real token source, so the fixture tree needs both files.
    for (const file of ['primitives.ts', 'scales.ts']) {
      cpSync(
        join(ROOT, 'packages/ui/src/tokens', file),
        join(root, 'packages/ui/src/tokens', file),
      );
    }
    for (const [rel, contents] of Object.entries(files)) {
      const path = join(root, rel);
      mkdirSync(join(path, '..'), { recursive: true });
      writeFileSync(path, contents);
    }
    return root;
  };

  it('is green across the real packages/ui', () => {
    const violations = analyzeTokens(ROOT);
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  });

  it.each([
    ['hex', 'const s = { color: "#B2EE2F" };'],
    ['rgb', 'const s = { color: "rgb(178,238,47)" };'],
    ['hsl', 'const s = { color: "hsl(80, 85%, 56%)" };'],
  ])('AC-4 — a raw %s colour in a component is red', (_label, source) => {
    const root = seed({ 'packages/ui/src/components/Button.tsx': source });
    const rules = analyzeTokens(root).map((v) => v.rule);
    expect(rules).toContain('raw-colour');
  });

  it('AC-4 — a direct primitive-token reference from a component is red (§4.1)', () => {
    const root = seed({
      'packages/ui/src/components/Button.tsx': 'const s = { color: "var(--vyra-lime-400)" };',
    });
    const found = analyzeTokens(root).filter((v) => v.rule === 'primitive-token-reference');
    expect(found).toHaveLength(1);
    expect(found[0]!.value).toBe('--vyra-lime-400');
  });

  it('a semantic-token reference is fine', () => {
    const root = seed({
      'packages/ui/src/components/Button.tsx': 'const s = { color: "var(--vyra-accent-solid)" };',
    });
    expect(analyzeTokens(root)).toEqual([]);
  });

  it('AC-4 — an off-scale CSS length is red', () => {
    const root = seed({ 'packages/ui/src/components/Card.tsx': 'const s = { padding: "13px" };' });
    const found = analyzeTokens(root).filter((v) => v.rule === 'off-scale-length');
    expect(found).toHaveLength(1);
    expect(found[0]!.value).toBe('13px');
  });

  it('an on-scale length is fine', () => {
    const root = seed({ 'packages/ui/src/components/Card.tsx': 'const s = { padding: "16px" };' });
    expect(analyzeTokens(root)).toEqual([]);
  });

  it('AC-4 — findings name the file, the line and the value', () => {
    const root = seed({
      'packages/ui/src/components/Button.tsx': 'const a = 1;\nconst s = { color: "#B2EE2F" };',
    });
    const violation = analyzeTokens(root)[0]!;
    expect(violation.file).toBe('packages/ui/src/components/Button.tsx');
    expect(violation.line).toBe(2);
    expect(violation.value).toContain('#B2EE2F');
  });

  it('AC-5 — more than one accent-solid fill in one subtree is red (PD-05)', () => {
    const root = seed({
      'packages/ui/src/components/Toolbar.tsx':
        'const a = "accent-solid";\nconst b = "accent-solid";',
    });
    const found = analyzeTokens(root).filter((v) => v.rule === 'accent-budget');
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain('at most one primary fill');
  });

  it('a single accent-solid fill is fine', () => {
    const root = seed({ 'packages/ui/src/components/Toolbar.tsx': 'const a = "accent-solid";' });
    expect(analyzeTokens(root)).toEqual([]);
  });

  it('does not police the token source itself', () => {
    expect(analyzeTokens(ROOT, ['packages/ui'])).toEqual([]);
  });
});

describe('AC-5 — the violet budget is named, not free use of the scale', () => {
  it('declares exactly the four sanctioned families of §4.5', () => {
    expect([...VIOLET_SEMANTIC_FAMILIES]).toEqual([
      'identity', 'provenance', 'series-2', 'knowledge',
    ]);
  });

  it('each family has a named semantic token', () => {
    for (const family of VIOLET_SEMANTIC_FAMILIES) {
      expect(VIOLET_TOKENS, `violet-${family} must be named`).toHaveProperty(`violet-${family}`);
    }
    expect(Object.keys(VIOLET_TOKENS)).toHaveLength(4);
  });

  it('every violet role points at the violet scale and nothing else', () => {
    for (const token of Object.values(VIOLET_TOKENS)) {
      expect(token.primitive).toMatch(/^violet-/);
    }
  });
});

describe('AC-6 — the token set is snapshot-recorded', () => {
  /**
   * Inline snapshot: a reviewer sees an added or removed token in the diff of
   * this file, which is the point. Renaming a semantic token is a breaking
   * change for every component and must be argued for.
   */
  const EXPECTED_SEMANTIC_TOKENS = [
    'accent-hover', 'accent-muted', 'accent-on-fill', 'accent-pressed', 'accent-solid', 'accent-text',
    'bg-base', 'bg-sunken',
    'border-accent', 'border-danger', 'border-default', 'border-strong', 'border-subtle',
    'status-active-fill', 'status-active-surface', 'status-active-text',
    'status-danger-fill', 'status-danger-surface', 'status-danger-text',
    'status-identity-fill', 'status-identity-surface', 'status-identity-text',
    'status-info-fill', 'status-info-surface', 'status-info-text',
    'status-neutral-fill', 'status-neutral-surface', 'status-neutral-text',
    'status-success-fill', 'status-success-surface', 'status-success-text',
    'status-warning-fill', 'status-warning-surface', 'status-warning-text',
    'surface-1', 'surface-2', 'surface-3', 'surface-4', 'surface-inverse',
    'text-disabled', 'text-inverse', 'text-on-accent', 'text-primary', 'text-secondary', 'text-tertiary',
    'violet-identity', 'violet-knowledge', 'violet-provenance', 'violet-series-2',
  ];

  it('the semantic token set matches the snapshot', () => {
    expect(Object.keys(SEMANTIC_TOKENS).sort()).toEqual(EXPECTED_SEMANTIC_TOKENS.sort());
  });

  it('every semantic token resolves to a concrete value in both themes', () => {
    for (const name of Object.keys(SEMANTIC_TOKENS) as SemanticTokenName[]) {
      expect(resolveSemantic(name, 'dark'), name).toMatch(/^(#|rgba?\()/);
      expect(resolveSemantic(name, 'light'), name).toMatch(/^(#|rgba?\()/);
    }
  });

  it('every semantic alias points at a primitive that exists', () => {
    for (const [name, token] of Object.entries(SEMANTIC_TOKENS)) {
      if (token.primitive === undefined) continue;
      expect(PRIMITIVE_TOKENS, `${name} -> ${token.primitive}`).toHaveProperty(token.primitive);
    }
  });

  it('every semantic token documents its use', () => {
    for (const [name, token] of Object.entries(SEMANTIC_TOKENS)) {
      expect(token.use.length, `${name} has no documented use`).toBeGreaterThan(3);
    }
  });
});

describe('P18.04/P18.05/P18.06 — the design-system lint rules', () => {
  const seedUi = (files: Record<string, string>) => {
    const root = mkdtempSync(join(tmpdir(), 'vyra-dslint-'));
    temporary.push(root);
    mkdirSync(join(root, 'packages/ui/src/tokens'), { recursive: true });
    for (const file of ['primitives.ts', 'scales.ts']) {
      cpSync(join(ROOT, 'packages/ui/src/tokens', file), join(root, 'packages/ui/src/tokens', file));
    }
    for (const [rel, contents] of Object.entries(files)) {
      const path = join(root, rel);
      mkdirSync(join(path, '..'), { recursive: true });
      writeFileSync(path, contents);
    }
    return root;
  };

  it.each([
    ['height', 'const s = { transition: "height 180ms" };'],
    ['width', 'const s = { transition: "width 180ms" };'],
    ['box-shadow', 'const s = { transition: "box-shadow 180ms" };'],
    ['filter', 'const s = { transition: "filter 180ms" };'],
    ['left', 'const s = { transition: "left 180ms" };'],
  ])('P18.06 AC-2 — transitioning %s is red', (_p, source) => {
    const root = seedUi({ 'packages/ui/src/primitives/X.tsx': source });
    expect(analyzeTokens(root).map((v) => v.rule)).toContain('animated-property');
  });

  it('P18.06 AC-2 — transform and opacity are permitted', () => {
    const root = seedUi({
      'packages/ui/src/primitives/X.tsx': 'const s = { transition: "transform 180ms, opacity 120ms" };',
    });
    expect(analyzeTokens(root)).toEqual([]);
  });

  it('P18.06 AC-1 — a duration beyond 480ms is red', () => {
    const root = seedUi({
      'packages/ui/src/primitives/X.tsx': 'const s = { transition: "opacity 900ms" };',
    });
    const found = analyzeTokens(root).filter((v) => v.rule === 'duration-too-long');
    expect(found).toHaveLength(1);
    expect(found[0]!.value).toBe('900ms');
  });

  it('P18.06 AC-5 — an infinite animation outside the two indicators is red', () => {
    const root = seedUi({
      'packages/ui/src/primitives/X.tsx': 'const s = { animation: "spin 1s linear infinite" };',
    });
    expect(analyzeTokens(root).map((v) => v.rule)).toContain('unsanctioned-infinite-animation');
  });

  it('P18.06 AC-5 — glow-live and indeterminate progress may animate infinitely', () => {
    const root = seedUi({
      'packages/ui/src/primitives/X.tsx':
        'const a = { animation: "glow-live 2s infinite" };\nconst b = { animation: "indeterminate 1s infinite" };',
    });
    expect(analyzeTokens(root).filter((v) => v.rule === 'unsanctioned-infinite-animation')).toEqual([]);
  });

  it('P18.05 AC-3 — a shadow on a card is red (PD-04)', () => {
    const root = seedUi({
      'packages/ui/src/primitives/Card.tsx': 'const s = { boxShadow: "0 2px 4px #000" };\nconst t = "box-shadow: 0 1px 2px";',
    });
    expect(analyzeTokens(root).map((v) => v.rule)).toContain('shadow-on-flat-content');
  });

  it('P18.05 AC-3 — a shadow on a floating surface is permitted', () => {
    const root = seedUi({
      'packages/ui/src/primitives/Popover.tsx': 'const s = "box-shadow: var(--vyra-shadow-3)";',
    });
    expect(analyzeTokens(root).filter((v) => v.rule === 'shadow-on-flat-content')).toEqual([]);
  });

  it('P18.05 AC-5 — a backdrop blur outside the two scrims is red', () => {
    const root = seedUi({
      'packages/ui/src/primitives/Panel.tsx': 'const s = "backdrop-filter: blur(8px)";',
    });
    expect(analyzeTokens(root).map((v) => v.rule)).toContain('unsanctioned-blur');
  });

  it('P18.05 AC-5 — the modal scrim may blur, but not beyond 8px', () => {
    const ok = seedUi({ 'packages/ui/src/primitives/scrim.tsx': 'const s = "backdrop-filter: blur(8px)";' });
    expect(analyzeTokens(ok).filter((v) => v.rule.includes('blur'))).toEqual([]);

    const tooStrong = seedUi({
      'packages/ui/src/primitives/scrim.tsx': 'const s = "backdrop-filter: blur(20px)";',
    });
    expect(analyzeTokens(tooStrong).map((v) => v.rule)).toContain('blur-too-strong');
  });

  it('P18.04 AC-2 — a raw media query is red; breakpoints are declared once', () => {
    const root = seedUi({
      'packages/ui/src/primitives/X.tsx': 'const s = "@media (min-width: 1024px) { display: none }";',
    });
    const found = analyzeTokens(root).filter((v) => v.rule === 'raw-media-query');
    expect(found).toHaveLength(1);
    expect(found[0]!.value).toBe('1024px');
  });
});
