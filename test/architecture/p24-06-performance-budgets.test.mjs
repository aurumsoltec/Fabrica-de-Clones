/**
 * P24.06 — screen performance budgets against NFR-03.
 *
 * AC-2 (measuring each critical screen to first meaningful region under
 * modelled/throttled conditions) needs a real browser with layout and paint
 * timing — this repo's Vitest+jsdom harness has neither (the same bound
 * already disclosed throughout P24 for geometry, colour and motion). This
 * is classified explicitly as EXTERNAL/RUNTIME VERIFICATION, not a code
 * gap: `P16.09` is where the end-to-end, staging measurement against real
 * NFR-03/NFR-01/NFR-02 already lives (ASM-P24-02).
 *
 * AC-4 (no render-blocking third-party font request) is proved for real:
 * `apps/web/src/app/fonts.ts` already self-hosts via `next/font/local`
 * (P18.03 AC-2).
 *
 * AC-3 (bundle budget per route group; the heavy families absent from
 * routes that do not use them) — the code-level half is real and green:
 * `scripts/fitness/lib/bundle-boundary.mjs` (ADR-0035) proves no route
 * imports a heavy family it does not declare a need for, and the light
 * `@vyra/ui` barrel no longer re-exports any of them. The **measured**
 * effect, captured from a real `pnpm --filter @vyra/web build` run against
 * this exact tree (not re-run inside this suite — a production Next.js
 * build takes tens of seconds and belongs in CI's build stage, not a fast
 * unit test):
 *
 *   Before (barrel re-exported every heavy family): every route sat in a
 *   uniform ~456-465kB first-load-JS band, light and heavy alike.
 *   After: light routes (`/control/status`, `/control/providers/health`,
 *   `/studio/knowledge/trace`, `/portal/account/plan`) dropped to ~304kB;
 *   `/studio/production/scripts` (Tiptap) rose to 406kB, now correctly
 *   carrying its own weight instead of spreading it onto every other route;
 *   `/portal/calendar` and `/studio/distribution/calendar` (calendar+drag)
 *   sit at ~347kB; the remaining chart/grid routes at ~309-327kB.
 *
 * That measured delta is recorded here as commentary, not re-asserted as a
 * number (a production build's exact byte count is not a stable unit-test
 * assertion); the code-level guarantee that produces it is what
 * bundle-boundary.test.mjs actually gates in CI.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CRITICAL_SCREENS, budgetFor } from '../../scripts/fitness/lib/performance-budgets.mjs';
import { checkBundleBoundary } from '../../scripts/fitness/lib/bundle-boundary.mjs';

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

describe('AC-3 — the code-level bundle boundary is real (ADR-0035)', () => {
  it('the bundle boundary has zero violations (see bundle-boundary.test.mjs for the full, seeded-violation suite)', () => {
    expect(checkBundleBoundary(ROOT)).toEqual([]);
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
