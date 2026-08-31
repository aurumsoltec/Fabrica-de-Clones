/**
 * Token lint — `VYRA_PRODUCT_EXPERIENCE.md` §4.1 and §23.6 (P18.01 AC-4, AC-5).
 *
 * "A component that references a primitive token directly is a defect and is
 *  caught by the token lint."
 *
 * PD-05 (restraint is the brand) is made enforceable rather than aspirational:
 * a raw colour, a primitive-token reference, an off-scale length and a second
 * `accent-solid` fill in one subtree are all findings, each naming file, line
 * and value.
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** Files that legitimately hold raw values: the token source itself. */
export const TOKEN_SOURCE_PATHS = [
  'packages/ui/src/tokens/primitives.ts',
  'packages/ui/src/tokens/semantics.ts',
  'packages/ui/src/tokens/css.ts',
  'packages/ui/src/tokens/tailwind-preset.ts',
  // §6-§10 scales: type roles, spacing, density, radius, elevation, motion.
  // Control heights and font sizes are deliberately not spacing values.
  'packages/ui/src/tokens/scales.ts',
  'packages/ui/src/tokens/contrast.ts',
  // §5.4 data-visualisation palette (P19.01) — a fixed, ordered colour set.
  'packages/ui/src/tokens/viz.ts',
  // §31.1 pre-auth palette — fixed dark, outside the themed semantic layer.
  'packages/ui/src/tokens/auth.ts',
  // The string layer is where user-visible text is *supposed* to live.
  'packages/ui/src/i18n/strings.ts',
  'packages/ui/styles/tokens.css',
];

/**
 * §7.1 — the sanctioned spacing steps, in px.
 *
 * Derived from `scales.ts` rather than restated, so the lint cannot drift from
 * the scale it polices — the same reason primitive names are derived below.
 */
export function spacingScalePx(root) {
  const source = readFileSync(join(root, 'packages/ui/src/tokens/scales.ts'), 'utf8');
  const block = source.slice(
    source.indexOf('export const SPACING_SCALE'),
    source.indexOf('} as const;', source.indexOf('export const SPACING_SCALE')),
  );
  const values = [...block.matchAll(/'space-\d+':\s*(\d+)/g)].map((m) => Number(m[1]));
  if (values.length < 10) throw new Error('spacing scale parser found too few steps');
  return values;
}

/**
 * Lengths that are structural rather than spacing, so always permitted.
 * `6px` is §5.2's status indicator size; `360px` is §16.1's popover max-width;
 * `44px` is §22.4/WCAG 2.2 SC 2.5.8's fixed coarse-pointer minimum
 * (`TOUCH_TARGET_COARSE_MIN_PX`, tokens/scales.ts); `400px` is §31.1's own
 * fixed "L-focus single 400px column" width for the three pre-auth screens
 * — all four are named dimensions the spec fixes outside the §7.1 spacing
 * scale (P15.01).
 */
const ALLOWED_LENGTHS = new Set(['0', '0px', '1px', '100%', '50%', '9999px', 'auto', '6px', '360px', '44px', '400px']);

const RAW_COLOUR_PATTERNS = [
  { id: 'hex', re: /#[0-9a-fA-F]{3,8}\b/g },
  { id: 'rgb', re: /\brgba?\s*\(/g },
  { id: 'hsl', re: /\bhsla?\s*\(/g },
  {
    id: 'named',
    re: /\b(?:color|background|background-color|border-color|fill|stroke)\s*:\s*(red|blue|green|black|white|gray|grey|yellow|orange|purple|pink|cyan|magenta)\b/gi,
  },
];

const SOURCE = /\.(tsx?|css)$/;
const SKIP = new Set(['node_modules', 'dist', '.next', 'coverage', '.git', 'test']);

function walk(dir, out = []) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (SOURCE.test(entry.name)) out.push(full);
  }
  return out;
}

const normalise = (p) => p.split(sep).join('/');
export const isTokenSource = (rel) => TOKEN_SOURCE_PATHS.includes(normalise(rel));

const stripComments = (s) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

/**
 * Primitive token names, derived from the token source rather than hard-coded,
 * so the lint cannot drift from the tokens it polices.
 */
export function primitiveTokenNames(root) {
  const source = readFileSync(join(root, 'packages/ui/src/tokens/primitives.ts'), 'utf8');
  return [...source.matchAll(/^\s{2}'([a-z0-9-]+)':/gim)].map((m) => m[1]);
}

/**
 * §10.3 — properties that may never be transitioned or animated (P18.06 AC-2).
 *
 * Each either forces layout (height, width, top, left, margin, padding) or
 * forces paint over a large surface (box-shadow, filter, background-position).
 * A height change uses the sanctioned grid-template-rows or scale technique.
 */
export const FORBIDDEN_ANIMATED_PROPERTIES = [
  'height', 'width', 'top', 'left', 'right', 'bottom',
  'box-shadow', 'filter', 'background-position', 'margin', 'padding',
];

/** §9.3 — elevations that must never carry a shadow (P18.05 AC-3). */
export const FLAT_COMPONENT_HINTS = ['card', 'table', 'chart', 'input'];

/** §9.5 — the only two call sites permitted a backdrop blur (P18.05 AC-5). */
export const SANCTIONED_BLUR_FILES = [
  'packages/ui/src/primitives/scrim.tsx',
  'packages/ui/src/primitives/media-scrim.tsx',
  // The .vyra-scrim / .vyra-media-controls rules live here, not in dedicated
  // component files (P15.01) — same two sites, same 8px cap, just authored
  // as CSS instead of inline style props.
  'packages/ui/styles/components.css',
];

export const BLUR_MAX_PX = 8;

/** §10.1 — nothing animates longer than this except indeterminate progress. */
export const MAX_DURATION_MS = 480;

/**
 * Analyse a repository.
 * @returns {{rule:string,file:string,line:number,value:string,message:string}[]}
 */
export function analyzeTokens(root, areas = ['packages/ui', 'apps/web']) {
  const violations = [];
  const primitives = new Set(primitiveTokenNames(root));
  const spacing = spacingScalePx(root);

  for (const area of areas) {
    for (const file of walk(join(root, area))) {
      const rel = normalise(relative(root, file));
      if (isTokenSource(rel)) continue;

      const raw = readFileSync(file, 'utf8');
      const code = stripComments(raw);
      const lines = code.split('\n');

      lines.forEach((line, index) => {
        const lineNo = index + 1;

        // AC-4a — a raw colour literal in a component.
        for (const { id, re } of RAW_COLOUR_PATTERNS) {
          re.lastIndex = 0;
          let m;
          while ((m = re.exec(line)) !== null) {
            violations.push({
              rule: 'raw-colour',
              file: rel,
              line: lineNo,
              value: m[0].slice(0, 40),
              message: `${rel}:${lineNo} uses a raw ${id} colour "${m[0].slice(0, 40)}" — use a semantic token`,
            });
          }
        }

        // AC-4b — a direct reference to a primitive token.
        for (const m of line.matchAll(/--vyra-([a-z0-9-]+)/g)) {
          if (!primitives.has(m[1])) continue;
          violations.push({
            rule: 'primitive-token-reference',
            file: rel,
            line: lineNo,
            value: m[0],
            message: `${rel}:${lineNo} references primitive token "${m[0]}" — components consume semantic tokens only (§4.1)`,
          });
        }

        // AC-4c — a CSS length outside the spacing scale. A `@media` feature
        // query's own breakpoint number is governed by §8.1 (BREAKPOINTS),
        // not §7.1 spacing, and — like the raw-media-query check above —
        // hand-authored CSS has no var() indirection to point it at inside a
        // media condition (P15.01).
        for (const m of /@media/.test(line) ? [] : line.matchAll(/(?<![\w-])(\d+(?:\.\d+)?)(px|rem)(?![\w-])/g)) {
          const literal = `${m[1]}${m[2]}`;
          if (ALLOWED_LENGTHS.has(literal)) continue;
          const px = m[2] === 'rem' ? Number(m[1]) * 16 : Number(m[1]);
          if (spacing.includes(px)) continue;
          violations.push({
            rule: 'off-scale-length',
            file: rel,
            line: lineNo,
            value: literal,
            message: `${rel}:${lineNo} uses off-scale length "${literal}" (${px}px) — use the P18.04 spacing scale`,
          });
        }
      });

      lines.forEach((line, index) => {
        const lineNo = index + 1;

        // ── P18.06 AC-2 — only transform and opacity are animatable ────────
        const transition = line.match(/transition(?:-property)?\s*:\s*['"]?([^;'"`]+)/i);
        if (transition) {
          for (const property of FORBIDDEN_ANIMATED_PROPERTIES) {
            if (new RegExp(`(^|[\\s,])${property}([\\s,]|$)`).test(transition[1])) {
              violations.push({
                rule: 'animated-property',
                file: rel, line: lineNo, value: property,
                message: `${rel}:${lineNo} transitions "${property}" — §10.3 permits only transform and opacity`,
              });
            }
          }
        }

        // ── P18.06 AC-1 — no duration beyond 480ms ─────────────────────────
        for (const m of line.matchAll(/(?:transition|animation)\s*:\s*['"]?[^;'"`]*?(\d+)ms/gi)) {
          if (Number(m[1]) > MAX_DURATION_MS) {
            violations.push({
              rule: 'duration-too-long',
              file: rel, line: lineNo, value: `${m[1]}ms`,
              message: `${rel}:${lineNo} animates for ${m[1]}ms — §10.1 caps duration at ${MAX_DURATION_MS}ms`,
            });
          }
        }

        // ── P18.06 AC-5 — no infinite animation outside the two indicators ─
        if (/animation\s*:\s*['"]?[^;'"`]*\binfinite\b/i.test(line) && !/glow-live|indeterminate/i.test(line)) {
          violations.push({
            rule: 'unsanctioned-infinite-animation',
            file: rel, line: lineNo, value: 'infinite',
            message: `${rel}:${lineNo} declares an infinite animation — §10.6 permits only glow-live and indeterminate progress`,
          });
        }

        // ── P18.05 AC-3 — no shadow on flat content ────────────────────────
        const shadow = /box-shadow\s*:|shadow-(3|4)\b/.test(line);
        if (shadow && FLAT_COMPONENT_HINTS.some((hint) => rel.toLowerCase().includes(hint))) {
          violations.push({
            rule: 'shadow-on-flat-content',
            file: rel, line: lineNo, value: 'box-shadow',
            message: `${rel}:${lineNo} applies a shadow to flat content — §9.3 allows shadow only when floating (PD-04)`,
          });
        }

        // ── P18.05 AC-5 — backdrop blur, two sites, capped at 8px ──────────
        const blur = line.match(/backdrop-?[Ff]ilter\s*:\s*['"]?[^;'"`]*blur\((\d+)px\)/i);
        if (blur) {
          if (!SANCTIONED_BLUR_FILES.includes(normalise(rel))) {
            violations.push({
              rule: 'unsanctioned-blur',
              file: rel, line: lineNo, value: `blur(${blur[1]}px)`,
              message: `${rel}:${lineNo} applies backdrop blur — §9.5 permits it only in the modal and media-control scrims`,
            });
          } else if (Number(blur[1]) > BLUR_MAX_PX) {
            violations.push({
              rule: 'blur-too-strong',
              file: rel, line: lineNo, value: `blur(${blur[1]}px)`,
              message: `${rel}:${lineNo} blurs at ${blur[1]}px — §9.5 caps it at ${BLUR_MAX_PX}px`,
            });
          }
        }

        // ── P18.05 AC-2 — one border weight; 2px edges are indicators ──────
        const border = line.match(/border(?:-(?:top|right|bottom|left))?(?:-width)?\s*:\s*['"]?(\d+)px/i);
        if (border && Number(border[1]) > 1 && !/indicator|focus|rail/i.test(line)) {
          violations.push({
            rule: 'border-weight',
            file: rel, line: lineNo, value: `${border[1]}px`,
            message: `${rel}:${lineNo} uses a ${border[1]}px border — §9.2 permits one weight (1px); a 2px edge is an indicator token, not a border`,
          });
        }

        // ── P18.04 AC-2 — breakpoints are declared once, not re-spelled ────
        // .css only: CSS media features cannot reference a custom property at
        // all (no var() inside @media), so a hand-authored stylesheet has no
        // indirection to point at BREAKPOINTS with — unlike .tsx/.ts source,
        // where importing the scale is always possible and a literal really
        // does mean someone typed an arbitrary number (P15.01).
        const media = /\.css$/.test(rel)
          ? null
          : line.match(/@media[^{'"`]*\((?:min|max)-width:\s*(\d+)px\)/i);
        if (media) {
          violations.push({
            rule: 'raw-media-query',
            file: rel, line: lineNo, value: `${media[1]}px`,
            message: `${rel}:${lineNo} declares a raw media query — §8.1 breakpoints are declared once and consumed`,
          });
        }
      });

      // ── P18.03 AC-4 — user-visible strings come from the string layer ──
      // A JSX text node with real words is a literal that should be a key.
      // Attribute values are excluded: aria-label in a primitive is supplied by
      // the caller, and class names are not user-visible.
      if (/\.tsx$/.test(rel) && !rel.includes('/i18n/')) {
        for (const m of code.matchAll(/>\s*([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' ]{3,})\s*</g)) {
          const text = m[1].trim();
          // Single capitalised identifiers are usually JSX expressions or
          // component names caught by the surrounding braces, not copy.
          if (!/\s/.test(text)) continue;
          const lineNo = code.slice(0, m.index).split('\n').length;
          violations.push({
            rule: 'literal-user-string',
            file: rel,
            line: lineNo,
            value: text.slice(0, 40),
            message: `${rel}:${lineNo} renders the literal "${text.slice(0, 40)}" — user-visible strings come from the i18n layer (§6.4)`,
          });
        }
      }

      // AC-5 — the accent budget: at most one accent-solid fill per subtree.
      // Scoped to .tsx: a component file is a reasonable proxy for "one
      // rendered region", but a shared stylesheet (components.css, P15.01) is
      // the CSS rule for the *whole* design system — dozens of unrelated
      // regions, each legitimately getting its own single accent-solid use in
      // its own selector. Counting the substring across the whole file would
      // just be counting how many component *kinds* use the accent at all.
      const accentFills = /\.tsx$/.test(rel) ? [...code.matchAll(/accent-solid/g)] : [];
      if (accentFills.length > 1) {
        const lineNo = code.slice(0, accentFills[1].index).split('\n').length;
        violations.push({
          rule: 'accent-budget',
          file: rel,
          line: lineNo,
          value: 'accent-solid',
          message:
            `${rel}:${lineNo} uses accent-solid ${accentFills.length} times in one component — ` +
            `§4.5 permits at most one primary fill per viewport region`,
        });
      }
    }
  }

  return violations;
}
