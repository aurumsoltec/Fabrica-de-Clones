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

/** Lengths that are structural rather than spacing, so always permitted. */
const ALLOWED_LENGTHS = new Set(['0', '0px', '1px', '100%', '50%', '9999px', 'auto']);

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

        // AC-4c — a CSS length outside the spacing scale.
        for (const m of line.matchAll(/(?<![\w-])(\d+(?:\.\d+)?)(px|rem)(?![\w-])/g)) {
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

      // AC-5 — the accent budget: at most one accent-solid fill per subtree.
      const accentFills = [...code.matchAll(/accent-solid/g)];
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
