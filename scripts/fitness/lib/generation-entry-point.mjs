/**
 * FF-30 — "Consent is enforced before every generation" (P5.07).
 *
 * Pure analysis library, mirroring `lib/route-manifest.mjs`'s shape: it
 * takes a repository root and returns every `@GenerationEntryPoint`-marked
 * method plus violations; it never exits or prints.
 * `ff-30-consent-guard.mjs` is the CI entry point,
 * `test/architecture/ff-30.test.mjs` drives this same library against
 * seeded fixture trees so the check is proven to go red, not merely to go
 * green (P5.07's verification gate).
 */

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

/** Text inside the parentheses opened at `openIndex`, balancing nesting. */
function balanced(text, openIndex) {
  let depth = 0;
  for (let i = openIndex; i < text.length; i += 1) {
    const c = text[i];
    if ('([{'.includes(c)) depth += 1;
    else if (')]}'.includes(c)) {
      depth -= 1;
      if (depth === 0) return { body: text.slice(openIndex + 1, i), end: i + 1 };
    }
  }
  return null;
}

/** Every `@Identifier(...)` decorator occurrence in `text`, in source order. */
function findDecorators(text) {
  const found = [];
  const re = /@([A-Za-z_$][\w$]*)\s*\(/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const openIndex = m.index + m[0].length - 1;
    const balancedResult = balanced(text, openIndex);
    if (!balancedResult) continue;
    found.push({ name: m[1], args: balancedResult.body, start: m.index, end: balancedResult.end });
  }
  return found;
}

/** Groups decorators that sit directly above one another into blocks. */
function groupAdjacent(decorators, text) {
  const blocks = [];
  let current = [];
  for (const d of decorators) {
    if (current.length === 0) {
      current.push(d);
      continue;
    }
    const gap = text.slice(current[current.length - 1].end, d.start);
    if (/^\s*$/.test(gap)) {
      current.push(d);
    } else {
      blocks.push(current);
      current = [d];
    }
  }
  if (current.length) blocks.push(current);
  return blocks;
}

/**
 * Enumerate every `@GenerationEntryPoint(...)`-marked method under
 * `apps/api/src` (P5.07 AC-1 — enumerable from code). AC-2: a marked method
 * with no `@ConsentGuarded()` beside it is a violation naming the method.
 */
export function analyzeGenerationEntryPoints(root, apiSrcRelative = join('apps', 'api', 'src')) {
  const base = join(root, apiSrcRelative);
  const violations = [];
  const entryPoints = [];

  for (const file of walk(base)) {
    const rel = relative(root, file);
    // Comments stripped first (mirrors lib/graph.mjs's extractImports): a
    // JSDoc usage example must never be mistaken for a real decorator.
    const text = readFileSync(file, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
      .replace(/(^|[^:])\/\/.*$/gm, '$1');
    const decorators = findDecorators(text);
    const blocks = groupAdjacent(decorators, text);

    for (const block of blocks) {
      const marker = block.find((d) => d.name === 'GenerationEntryPoint');
      if (!marker) continue;

      const guarded = block.some((d) => d.name === 'ConsentGuarded');
      const kindMatch = /^['"](voice|video)['"]/.exec(marker.args.trim());
      const kind = kindMatch ? kindMatch[1] : 'unknown';

      const afterBlockEnd = block[block.length - 1].end;
      const signatureMatch = /\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*\(/.exec(
        text.slice(afterBlockEnd, afterBlockEnd + 200),
      );
      const handlerName = signatureMatch ? signatureMatch[1] : '(unknown method)';

      entryPoints.push({ file: rel, kind, handler: handlerName, guarded });

      if (!guarded) {
        violations.push({
          rule: 'missing-consent-guard',
          file: rel,
          handler: handlerName,
          message: `${rel}: generation entry point "${handlerName}" (${kind}) declares no @ConsentGuarded() — every generation entry point must call the consent guard before provider submission (FF-30)`,
        });
      }
    }
  }

  return { entryPoints, violations };
}
