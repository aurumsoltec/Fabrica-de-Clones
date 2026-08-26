import { PRIMITIVE_TOKENS } from './primitives';
import {
  LIGHT_THEME_OVERRIDES,
  SEMANTIC_TOKENS,
  type SemanticToken,
  type SemanticTokenName,
} from './semantics';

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
 * transcribe VYRA_PRODUCT_EXPERIENCE.md §4 and §5. A test asserts regeneration
 * is byte-identical, so editing this file by hand is caught in CI.
 */`;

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

  lines.push('}');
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
