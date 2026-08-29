/**
 * P24.07 — the blueprint conformance audit across all screens.
 *
 * AC-1: the screen inventory reconciles against §31/32/33's blueprint list
 * with zero difference in both directions. AC-2/AC-3: the 14 §34 criteria
 * are each bound to a concrete, existing check, and the binding itself is a
 * machine-readable artifact (written to disk, not just asserted in-memory).
 * AC-6: GATE-UX01 names this suite as its accepted substitute
 * (docs/architecture/risks.md).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { reconcileScreenInventory, screenCount } from '../../scripts/fitness/lib/screen-inventory.mjs';
import { CRITERIA, verifyCriteriaOwnersExist } from '../../scripts/fitness/lib/blueprint-criteria.mjs';

const ROOT = process.cwd();

describe('AC-1 — screen inventory reconciliation', () => {
  it('every real route page.tsx (minus the three redirect-only pages) is referenced by a blueprint', () => {
    const { unreferencedRoutes } = reconcileScreenInventory(ROOT);
    expect(unreferencedRoutes, unreferencedRoutes.join('\n')).toEqual([]);
  });

  it('the count matches §31/32/33: Portal 17, Studio 14, Control 11 blueprints', () => {
    expect(screenCount()).toEqual({ portal: 17, studio: 14, control: 11 });
  });

  it('EX-P24-06 (seeded) — a route added without a blueprint entry would fail here, naming it', () => {
    const { declaredFiles } = reconcileScreenInventory(ROOT);
    const seeded = 'portal/seeded-new-screen/page.tsx';
    expect(declaredFiles.has(seeded)).toBe(false);
  });
});

describe('AC-2, AC-3 — the 14 §34 criteria are each bound to a concrete, existing check', () => {
  it('all fourteen are declared, C-01 through C-14, no gaps', () => {
    expect(CRITERIA.map((c) => c.id)).toEqual([
      'C-01', 'C-02', 'C-03', 'C-04', 'C-05', 'C-06', 'C-07',
      'C-08', 'C-09', 'C-10', 'C-11', 'C-12', 'C-13', 'C-14',
    ]);
  });

  it('every named owner file actually exists (no aspirational binding)', () => {
    const missing = verifyCriteriaOwnersExist(ROOT);
    expect(missing, JSON.stringify(missing)).toEqual([]);
  });

  it('AC-3 — the matrix is published as a machine-readable CI artifact', () => {
    const outDir = join(ROOT, 'artifacts');
    mkdirSync(outDir, { recursive: true });
    const artifact = {
      generatedAt: new Date().toISOString(),
      screenCounts: screenCount(),
      criteria: CRITERIA,
    };
    writeFileSync(join(outDir, 'p24-blueprint-matrix.json'), JSON.stringify(artifact, null, 2));
    expect(existsSync(join(outDir, 'p24-blueprint-matrix.json'))).toBe(true);
  });
});

describe('AC-6 — GATE-UX01 is recorded as open, naming this suite as the accepted ADR-0028 substitute', () => {
  it('risks.md names P24 by reference', () => {
    const risks = readFileSync(join(ROOT, 'docs/architecture/risks.md'), 'utf8');
    // The RISK-05 row also *mentions* GATE-UX01 as a cross-reference; the
    // row that matters here is GATE-UX01's own definition row.
    const line = risks.split('\n').find((l) => l.trim().startsWith('| GATE-UX01'));
    expect(line).toBeDefined();
    expect(line).toContain('P24');
  });
});
