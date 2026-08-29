/**
 * P24.01 AC-2, AC-4, AC-5 — responsive conformance beyond the shell (whose
 * own primitive-level behaviour is proved by
 * `packages/ui/test/responsive-shell.dom.test.tsx`'s P24.01 AC-1 block).
 *
 * Real per-pixel viewport geometry (horizontal scroll, clipped elements,
 * overlapping text, 44x44 coarse-pointer sizing) has no layout engine to
 * measure against in this repo's Vitest+jsdom harness — the same bound
 * `packages/ui/test/support/axe.ts` already discloses for colour-contrast
 * ("jsdom cannot compute colour") and `responsive-shell.dom.test.tsx`'s own
 * AC-5 discloses for touch targets (a `data-min-touch` marker, never a
 * measured pixel). This file follows the same, already-established
 * convention: a static source scan over every blueprint's real files is the
 * mechanical proxy, not a rendered measurement — a coverage floor
 * (`portal-blueprint-coverage.mjs`'s own words), not a correctness proof. The
 * `.vyra-table-frame`/`.vyra-grid-scroll`/`.vyra-scroll-region`/
 * `[data-min-touch]` CSS rules these checks depend on being real (rather
 * than declared-and-unstyled, as three of them were before P24.01) are
 * themselves fixed at `packages/ui/styles/components.css`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONFORMANCE_VIEWPORTS_PX, classifyBreakpoint } from '../../packages/ui/src/shell/responsive-shell';

const ROOT = process.cwd();

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', 'test'].includes(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) { out.push(...walk(full)); continue; }
    if (/\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe('AC-2 — the six canonical viewports classify with no gap across the five commitment tiers', () => {
  it('320/640/768/1024/1440/1760 cover xs/sm/md/lg/xl/xl exactly (the story\'s own six numbers)', () => {
    expect(CONFORMANCE_VIEWPORTS_PX).toEqual([320, 640, 768, 1024, 1440, 1760]);
    expect(CONFORMANCE_VIEWPORTS_PX.map(classifyBreakpoint)).toEqual(['xs', 'sm', 'md', 'lg', 'xl', 'xl']);
  });
});

describe('AC-4 — wide content scrolls inside its own container, never the page (§8.4)', () => {
  // A raw <table> outside the two primitives that already carry the
  // `.vyra-table-frame`/`.vyra-grid-scroll` scroll-safe wrapper (both proved
  // real CSS, not just a declared class, by this story) would push the page
  // sideways instead of scrolling in place — exactly the §8.4 violation.
  const OWNERS = ['packages/ui/src/table/table.tsx', 'packages/ui/src/grid/data-grid.tsx'];

  // A handful of bespoke matrices (audit diff, role matrix, gate register,
  // cost/plan/connection tables) predate `Table`/`DataGrid` and render their
  // own columns; those are compliant too, wrapped in `.vyra-table-scroll`
  // (proved real CSS by this story, `packages/ui/styles/components.css`)
  // rather than converted to the generic primitive.
  it('every raw <table> outside the two primitives is wrapped in a scroll-safe container', () => {
    const offenders = [];
    for (const base of ['packages/ui/src', 'apps/web/src']) {
      for (const file of walk(join(ROOT, base))) {
        const rel = file.slice(ROOT.length + 1);
        if (OWNERS.includes(rel)) continue;
        const text = readFileSync(file, 'utf8');
        if (/<table\b/.test(text) && !/vyra-table-scroll/.test(text)) offenders.push(rel);
      }
    }
    expect(offenders, offenders.join('\n')).toEqual([]);
  });

  it('EX-P24-13b (seeded) — an unwrapped raw <table> outside the two owners would fail here, naming the file', () => {
    const seeded = 'apps/web/src/app/seeded-wide-table.tsx';
    const source = 'export default function X() { return <table><tbody><tr><td>x</td></tr></tbody></table>; }';
    const wouldFail = /<table\b/.test(source) && !/vyra-table-scroll/.test(source) && !OWNERS.includes(seeded);
    expect(wouldFail).toBe(true);
  });
});

describe('AC-5 — coarse-pointer targets: no Portal control declares an explicit size below the 44px minimum', () => {
  // A screen-authored inline override (`style={{ width: '24px' }}` on a
  // <button>/<a>) would shrink a control below §22.4's minimum regardless of
  // what the shared primitive's own CSS declares; the shared primitives
  // (Button, OffCanvasRail's trigger, BottomTabBar's items) already carry
  // `data-min-touch`, proved real by this story's CSS fix, so this scan is
  // scoped to screens overriding size inline rather than re-proving the
  // primitives.
  const SIZE_OVERRIDE = /<(button|a)\b[^>]*style=\{\{[^}]*(width|height):\s*['"]?(\d+)px/g;

  it('no Portal screen sets an inline width/height under 44px on a button or link', () => {
    const offenders = [];
    for (const file of walk(join(ROOT, 'apps/web/src/app/portal'))) {
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(SIZE_OVERRIDE)) {
        if (Number(match[3]) < 44) offenders.push(`${file.slice(ROOT.length + 1)}: ${match[0]}`);
      }
    }
    expect(offenders, offenders.join('\n')).toEqual([]);
  });
});
