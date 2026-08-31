import { AUTH_CHROME_PX, AUTH_TOKENS } from './auth';
import { PRIMITIVE_TOKENS } from './primitives';
import {
  LIGHT_THEME_OVERRIDES,
  SEMANTIC_TOKENS,
  type SemanticToken,
  type SemanticTokenName,
} from './semantics';
import {
  DENSITY_MODES,
  DENSITY_TOKENS,
  DURATION_TOKENS,
  EASING_TOKENS,
  FONT_FAMILIES,
  GLOW_TOKENS,
  GRID,
  INDICATOR_TOKENS,
  RADIUS_SCALE,
  SANCTIONED_GRADIENTS,
  SCRIM_COLOUR,
  SHADOW_TOKENS,
  SPACING_SCALE,
  TYPE_ROLES,
} from './scales';
import { VIZ_TOKENS } from './viz';

/**
 * CSS custom-property generation (P18.01 AC-1).
 *
 * "Both are exported as CSS custom properties **and** as a typed TypeScript
 *  object, generated from one source so the two can never drift."
 *
 * The TypeScript objects in `primitives.ts` / `semantics.ts` are that source;
 * this module renders them. The generated CSS is committed and a test asserts
 * regeneration is byte-identical, exactly as FF-18 does for OpenAPI.
 */

/** §4.1 naming: `--vyra-<category>-<role>[-<step>]`. */
export const cssVarName = (token: string): string => `--vyra-${token}`;

/** Render a semantic token as a value, referencing its primitive via var(). */
function renderSemantic(token: SemanticToken): string {
  if (token.value !== undefined) return token.value;
  return `var(${cssVarName(token.primitive!)})`;
}

const BANNER = `/* GENERATED FILE — DO NOT EDIT.
 *
 * Produced by \`pnpm tokens:generate\` from packages/ui/src/tokens/*.ts, which
 * transcribe VYRA_PRODUCT_EXPERIENCE.md §4-§10. A test asserts regeneration
 * is byte-identical, so editing this file by hand is caught in CI.
 *
 * Colour (§4-§5) was the original P18.01 scope; spacing/radius/shadow/glow/
 * motion/typography/density (§6-§10) were added by P15.01 once
 * packages/ui/styles/components.css needed them as var() references rather
 * than component-side literals — scales.ts already carried this data, it was
 * simply never rendered to CSS.
 */`;

/**
 * §3.1 shell chrome — not spacing (margin/padding/gap), so it lives outside
 * `SPACING_SCALE`, but it still must not be a literal re-typed in
 * `components.css`. Mirrors `shell/app-shell.tsx`'s `TOPBAR_HEIGHT_PX`,
 * `RAIL_WIDTH_EXPANDED_PX`, `RAIL_WIDTH_COLLAPSED_PX` — component-owned
 * constants (P20.01), not re-derived here; kept in sync by
 * `packages/ui/test/tokens.test.ts` (P15.01).
 */
export const SHELL_CHROME_PX = {
  'shell-topbar-h': 56,
  'shell-rail-w-expanded': 248,
  'shell-rail-w-collapsed': 64,
} as const;

/** §7.1 — every spacing step is a whole-pixel length. */
function renderSpacingValue(px: number): string {
  return `${px}px`;
}

/** §9.1 — radius steps are px; `radius-full` alone renders as an unbounded pill. */
function renderRadiusValue(name: string, px: number): string {
  return name === 'radius-full' ? '9999px' : `${px}px`;
}

export function renderTokenCss(): string {
  const lines: string[] = [BANNER, '', ':root {'];

  lines.push('  /* ── Primitive tokens — raw values (§4.2–§4.5, §5.1) ─────────── */');
  lines.push('  /* Never referenced by a component; the token lint enforces it. */');
  for (const [name, value] of Object.entries(PRIMITIVE_TOKENS)) {
    lines.push(`  ${cssVarName(name)}: ${value};`);
  }

  lines.push('');
  lines.push('  /* ── Semantic tokens — roles. The component-facing contract. ── */');
  for (const [name, token] of Object.entries(SEMANTIC_TOKENS)) {
    lines.push(`  ${cssVarName(name)}: ${renderSemantic(token)};`);
  }

  lines.push('');
  lines.push('  /* ── §5.4 Data-visualisation palette — ordered, fixed assignment ─ */');
  for (const [name, value] of Object.entries(VIZ_TOKENS)) {
    lines.push(`  ${cssVarName(name)}: ${value};`);
  }

  lines.push('');
  lines.push('  /* ── §31.1 Pre-auth palette — fixed dark, never theme-remapped ─── */');
  for (const [name, value] of Object.entries(AUTH_TOKENS)) {
    lines.push(`  ${cssVarName(name)}: ${value};`);
  }

  lines.push('');
  lines.push('  /* ── §31.1 Pre-auth chrome dimensions — furniture, not spacing ─── */');
  for (const [name, px] of Object.entries(AUTH_CHROME_PX)) {
    lines.push(`  ${cssVarName(name)}: ${px}px;`);
  }

  lines.push('');
  lines.push('  /* ── §7.1 Spacing scale — the only source of margin/padding/gap ── */');
  for (const [name, px] of Object.entries(SPACING_SCALE)) {
    lines.push(`  ${cssVarName(name)}: ${renderSpacingValue(px)};`);
  }

  lines.push('');
  lines.push('  /* ── §9.1 Radius scale ────────────────────────────────────────── */');
  for (const [name, px] of Object.entries(RADIUS_SCALE)) {
    lines.push(`  ${cssVarName(name)}: ${renderRadiusValue(name, px)};`);
  }

  lines.push('');
  lines.push('  /* ── §9.2 Indicator widths — the two sanctioned 2px exceptions ─── */');
  for (const [name, value] of Object.entries(INDICATOR_TOKENS)) {
    lines.push(`  ${cssVarName(name)}: ${value};`);
  }

  lines.push('');
  lines.push('  /* ── §9.3 Elevation shadows — e3/e4 only; e0-e2 float on surface ─ */');
  for (const [name, value] of Object.entries(SHADOW_TOKENS)) {
    lines.push(`  ${cssVarName(name)}: ${value};`);
  }

  lines.push('');
  lines.push('  /* ── §9.4 Glow — four sanctioned triggers, no fifth ──────────────*/');
  for (const [name, value] of Object.entries(GLOW_TOKENS)) {
    lines.push(`  ${cssVarName(name)}: ${value};`);
  }

  lines.push('');
  lines.push('  /* ── §10.1 Motion durations ───────────────────────────────────── */');
  for (const [name, ms] of Object.entries(DURATION_TOKENS)) {
    lines.push(`  ${cssVarName(name)}: ${ms}ms;`);
  }

  lines.push('');
  lines.push('  /* ── §10.2 Motion easing ──────────────────────────────────────── */');
  for (const [name, value] of Object.entries(EASING_TOKENS)) {
    lines.push(`  ${cssVarName(name)}: ${value};`);
  }

  lines.push('');
  lines.push('  /* ── §16.2 rule 4 Modal scrim / §5.6 sanctioned gradients ───────── */');
  lines.push(`  ${cssVarName('scrim')}: ${SCRIM_COLOUR};`);
  for (const [name, value] of Object.entries(SANCTIONED_GRADIENTS)) {
    lines.push(`  ${cssVarName(name)}: ${value};`);
  }

  lines.push('');
  lines.push('  /* ── §8.2 Grid ────────────────────────────────────────────────── */');
  lines.push(`  ${cssVarName('grid-gutter-lg')}: ${GRID.gutterAtLg}px;`);
  lines.push(`  ${cssVarName('grid-gutter-below-lg')}: ${GRID.gutterBelowLg}px;`);
  lines.push(`  ${cssVarName('grid-content-max')}: ${GRID.contentMax}px;`);
  lines.push(`  ${cssVarName('grid-reading-column-max')}: ${GRID.readingColumnMax}px;`);

  lines.push('');
  lines.push('  /* ── §3.1 Shell chrome dimensions — mirrors app-shell.tsx (P20.01) ── */');
  lines.push('  /* Not on the §7.1 spacing scale (chrome, not a margin/padding/gap);');
  lines.push('     tokenised so packages/ui/styles/components.css never re-guesses them. */');
  for (const [name, px] of Object.entries(SHELL_CHROME_PX)) {
    lines.push(`  ${cssVarName(name)}: ${px}px;`);
  }

  lines.push('');
  lines.push('  /* ── §6.1 Font families — bridged to the self-hosted next/font/local');
  lines.push('     variables apps/web applies via fontVariables on <html> (P18.03/P24) ── */');
  for (const [name, value] of Object.entries(FONT_FAMILIES)) {
    lines.push(`  ${cssVarName(name)}: ${value};`);
  }

  lines.push('');
  lines.push('  /* ── §6.2 Typography scale — indivisible role: size+line+tracking+weight ── */');
  for (const [name, r] of Object.entries(TYPE_ROLES)) {
    lines.push(`  ${cssVarName(`type-${name}-size`)}: ${r.size};`);
    lines.push(`  ${cssVarName(`type-${name}-line`)}: ${r.line};`);
    lines.push(`  ${cssVarName(`type-${name}-tracking`)}: ${r.tracking === '0' ? '0' : r.tracking};`);
    lines.push(`  ${cssVarName(`type-${name}-weight`)}: ${r.weight};`);
  }

  lines.push('');
  lines.push('  /* ── §7.4 Density — comfortable (Portal) is the root default ───── */');
  lines.push('  /* `.vyra-density[data-density]` below overrides per surface root. */');
  for (const [name, value] of Object.entries(DENSITY_TOKENS.comfortable)) {
    lines.push(`  ${cssVarName(name)}: ${value};`);
  }

  lines.push('}');
  lines.push('');
  lines.push('/* ── §7.4 Density modes — PD-08: data, never a component branch ─── */');
  for (const mode of DENSITY_MODES) {
    lines.push(`.vyra-density[data-density="${mode}"] {`);
    for (const [name, value] of Object.entries(DENSITY_TOKENS[mode])) {
      lines.push(`  ${cssVarName(name)}: ${value};`);
    }
    lines.push('}');
  }
  lines.push('');
  lines.push('/* ── §4.6 light theme — a remap of the same semantic tokens ───── */');
  lines.push('/* Theme resolution: explicit user choice -> prefers-color-scheme -> dark. */');
  lines.push('[data-theme="light"] {');
  for (const [name, token] of Object.entries(LIGHT_THEME_OVERRIDES)) {
    lines.push(`  ${cssVarName(name)}: ${renderSemantic(token as SemanticToken)};`);
  }
  lines.push('}');
  lines.push('');
  lines.push('@media (prefers-color-scheme: light) {');
  lines.push('  :root:not([data-theme="dark"]):not([data-theme="light"]) {');
  for (const [name, token] of Object.entries(LIGHT_THEME_OVERRIDES)) {
    lines.push(`    ${cssVarName(name)}: ${renderSemantic(token as SemanticToken)};`);
  }
  lines.push('  }');
  lines.push('}');
  lines.push('');

  return lines.join('\n');
}

/** The typed object half of AC-1: every semantic token as a `var()` reference. */
export const SEMANTIC_CSS_VARS: Readonly<Record<SemanticTokenName, string>> = Object.freeze(
  Object.fromEntries(
    (Object.keys(SEMANTIC_TOKENS) as SemanticTokenName[]).map((name) => [
      name,
      `var(${cssVarName(name)})`,
    ]),
  ) as Record<SemanticTokenName, string>,
);
