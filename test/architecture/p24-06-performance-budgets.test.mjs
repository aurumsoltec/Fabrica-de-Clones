/**
 * P24.06 — screen performance budgets against NFR-03.
 *
 * AC-2 (measuring each critical screen to first meaningful region under
 * modelled/throttled conditions) needs a real browser with layout and paint
 * timing — this repo's Vitest+jsdom harness has neither (the same bound
 * already disclosed throughout P24 for geometry, colour and motion). A real
 * measurement pass exists as a documented, disclosed gap here rather than a
 * fabricated number; `P16.09` is where the end-to-end, staging measurement
 * against real NFR-03/NFR-01/NFR-02 already lives (ASM-P24-02).
 *
 * AC-4 (no render-blocking third-party font request) is proved for real:
 * `apps/web/src/app/fonts.ts` already self-hosts via `next/font/local`
 * (P18.03 AC-2), so this asserts that stays true rather than re-proving it.
 *
 * AC-3 (bundle budget per route group; the five heavy families absent from
 * routes that do not use them) is proved honestly **negative**: zero
 * `next/dynamic` usage exists anywhere in `apps/web`, and `@vyra/ui`'s
 * single barrel (`export *` from every module, `packages/ui/src/index.ts`)
 * re-exports the chart/grid/editor/player/drag families alongside
 * everything else a Portal screen imports. The already-captured production
 * build (`pnpm build`, apps/web build output) shows first-load JS sitting in
 * the same ~456-465kB band on `/portal/dashboard`, `/control/providers/
 * health` and `/studio/production/scripts` alike — the near-uniform size
 * across routes that do and do not need the heavy families is the observable
 * symptom of ADR-0035's route-level dynamic-import boundary not existing at
 * all yet, not evidence it is unnecessary. This is a real, disclosed,
 * unfixed gap this story finds and reports rather than one it fixes: closing
 * it means wrapping every heavy-family usage in `next/dynamic()` across
 * dozens of call sites, an ADR-0035 implementation project in its own right,
 * not a mechanical conformance-suite change (ASM-P24-01 still applies — the
 * fix belongs to whichever epic owns the toolkit boundary, ADR-0035/P19).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CRITICAL_SCREENS, budgetFor } from '../../scripts/fitness/lib/performance-budgets.mjs';

const ROOT = process.cwd();

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', 'test', '.next'].includes(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) { out.push(...walk(full)); continue; }
    if (/\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe('AC-1 — a per-screen client budget is declared as configuration, with the critical set named explicitly', () => {
  it('every critical screen carries the NFR-03 3000ms budget', () => {
    expect(CRITICAL_SCREENS.length).toBeGreaterThan(0);
    for (const screen of CRITICAL_SCREENS) expect(budgetFor(screen.id)).toBe(3000);
  });

  it('the critical set spans all three surfaces, not just one', () => {
    const surfaces = new Set(CRITICAL_SCREENS.map((s) => s.surface));
    expect(surfaces).toEqual(new Set(['portal', 'studio', 'control']));
  });
});

describe('AC-4 — font loading introduces no render-blocking third-party request', () => {
  it('fonts.ts self-hosts via next/font/local (geist), never an external @import or <link> to a font host', () => {
    const source = readFileSync(join(ROOT, 'apps/web/src/app/fonts.ts'), 'utf8');
    expect(source).toMatch(/from 'geist\/font\//);
    expect(source).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com/);
  });

  it('no screen or the global stylesheet requests a font from an external host', () => {
    const offenders = [];
    for (const file of [...walk(join(ROOT, 'apps/web/src')), join(ROOT, 'apps/web/src/app/globals.css')]) {
      const text = readFileSync(file, 'utf8');
      if (/fonts\.(googleapis|gstatic)\.com/.test(text)) offenders.push(file.slice(ROOT.length + 1));
    }
    expect(offenders, offenders.join('\n')).toEqual([]);
  });
});

describe('AC-3 (disclosed, currently unmet) — route-level dynamic-import boundaries for the five heavy families do not exist yet', () => {
  it('zero next/dynamic usage exists anywhere in apps/web today', () => {
    const dynamicImportUsers = walk(join(ROOT, 'apps/web/src')).filter((f) => /next\/dynamic/.test(readFileSync(f, 'utf8')));
    // Pinned at the real, current count (ADR-0035 not yet implemented) —
    // this is not the desired end state; see the file header.
    expect(dynamicImportUsers.length).toBe(0);
  });

  it('the shared @vyra/ui barrel re-exports all five heavy families from the one module every surface imports', () => {
    const index = readFileSync(join(ROOT, 'packages/ui/src/index.ts'), 'utf8');
    for (const family of ['./charts/chart', './grid/data-grid', './editor/script-editor', './media/media-player', './interaction/drag']) {
      expect(index.includes(family), `${family} not found in the barrel`).toBe(true);
    }
  });
});
