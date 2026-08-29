/**
 * ADR-0035 / P24.06 AC-3 — the route-level dynamic-import/bundle boundary.
 * See scripts/fitness/lib/bundle-boundary.mjs for the mechanism and why.
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';
import { checkBundleBoundary, checkBarrelBoundary, checkScreenBoundary, HEAVY_FAMILIES } from '../../scripts/fitness/lib/bundle-boundary.mjs';

const REPO_ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

describe('the real repository — the boundary holds', () => {
  it('the light barrel re-exports none of the six heavy families', () => {
    const violations = checkBarrelBoundary(REPO_ROOT);
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  });

  it('no apps/web screen imports a heavy-family name from the bare @vyra/ui specifier', () => {
    const violations = checkScreenBoundary(REPO_ROOT);
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  });

  it('all six heavy families are declared, each with a subpath and at least one name', () => {
    const families = Object.keys(HEAVY_FAMILIES);
    expect(families.sort()).toEqual(['calendar', 'charts', 'drag', 'editor', 'grid', 'player'].sort());
    for (const [family, def] of Object.entries(HEAVY_FAMILIES)) {
      expect(def.subpath.startsWith('@vyra/ui/'), family).toBe(true);
      expect(def.names.length, family).toBeGreaterThan(0);
    }
  });
});

describe('EX (seeded) — a screen importing a heavy family from the bare barrel fails, naming the file/import', () => {
  it('a rogue screen importing DataGrid from "@vyra/ui" instead of "@vyra/ui/grid" is caught', () => {
    const root = mkdtempSync(join(tmpdir(), 'vyra-bundle-boundary-'));
    temporary.push(root);
    const rogueDir = join(root, 'apps', 'web', 'src', 'app', 'portal', 'seeded');
    mkdirSync(rogueDir, { recursive: true });
    writeFileSync(
      join(rogueDir, 'page.tsx'),
      `import { DataGrid, Button } from '@vyra/ui';\nexport default function X() { return <DataGrid />; }\n`,
    );
    const violations = checkScreenBoundary(root, join('apps', 'web', 'src'));
    expect(violations.length).toBe(1);
    expect(violations[0].name).toBe('DataGrid');
    expect(violations[0].family).toBe('grid');
    expect(violations[0].file).toContain('seeded/page.tsx');
  });

  it('a legitimate import of a light name (Button) alongside other light names raises nothing', () => {
    const root = mkdtempSync(join(tmpdir(), 'vyra-bundle-boundary-clean-'));
    temporary.push(root);
    const dir = join(root, 'apps', 'web', 'src', 'app', 'portal', 'clean');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'page.tsx'), `import { Button, Card, translate } from '@vyra/ui';\n`);
    expect(checkScreenBoundary(root, join('apps', 'web', 'src'))).toEqual([]);
  });

  it('a regressed barrel re-exporting the chart module again is caught, naming the family', () => {
    const root = mkdtempSync(join(tmpdir(), 'vyra-bundle-boundary-barrel-'));
    temporary.push(root);
    mkdirSync(join(root, 'packages', 'ui', 'src'), { recursive: true });
    writeFileSync(
      join(root, 'packages', 'ui', 'src', 'index.ts'),
      `export * from './table/table';\nexport * from './charts/chart';\n`,
    );
    const violations = checkBarrelBoundary(root);
    expect(violations.length).toBe(1);
    expect(violations[0].family).toBe('charts');
  });
});

describe('checkBundleBoundary — the combined entry point', () => {
  it('returns zero violations on the real repository', () => {
    expect(checkBundleBoundary(REPO_ROOT)).toEqual([]);
  });
});
