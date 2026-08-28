/**
 * ADR-0035 boundary — epic-P19.md AE1: "A screen importing Recharts, TanStack
 * Table, dnd-kit, Tiptap or Motion directly fails the boundary lint naming
 * the file."
 *
 * Mirrors test/architecture/ff-04.test.mjs: the real tree must be clean, and
 * a seeded violation in a throwaway repository must turn the check red and
 * name the offending file — the check is proven to go red, not merely to be
 * observed green.
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';

import { analyzeToolkitBoundary, TOOLKIT_LIBRARIES } from '../../scripts/fitness/lib/toolkit-boundary.mjs';
import { analyzeAll } from '../../scripts/fitness/lib/graph.mjs';

const REPO_ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

function seedFile(relPath, contents) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-toolkit-boundary-'));
  temporary.push(root);
  const full = join(root, relPath);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, contents);
  return root;
}

describe('ADR-0035 toolkit boundary — the real repository', () => {
  it('is clean: nothing outside packages/ui/src imports a sanctioned toolkit library directly', () => {
    const violations = analyzeToolkitBoundary(REPO_ROOT);
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  });

  it('is folded into FF-04 (ADR-0035: "the same dependency lint that enforces FF-04")', () => {
    const { toolkit, violations } = analyzeAll(REPO_ROOT);
    expect(toolkit).toEqual([]);
    // analyzeAll's combined violations already include the toolkit set.
    expect(violations.filter((v) => v.rule === 'toolkit-boundary')).toEqual([]);
  });
});

describe('EX-P19-01 — a seeded direct import turns the boundary lint red, naming the file', () => {
  it.each([
    ['recharts', `import { LineChart } from 'recharts';\nexport const x = LineChart;\n`],
    ['a Recharts sub-path', `import { Line } from 'recharts/es6/cartesian/Line';\nexport const x = Line;\n`],
    ['@tanstack/react-table', `import { useReactTable } from '@tanstack/react-table';\nexport const x = useReactTable;\n`],
    ['@dnd-kit/core', `import { DndContext } from '@dnd-kit/core';\nexport const x = DndContext;\n`],
    ['@dnd-kit/sortable', `import { useSortable } from '@dnd-kit/sortable';\nexport const x = useSortable;\n`],
    ['@tiptap/react', `import { useEditor } from '@tiptap/react';\nexport const x = useEditor;\n`],
    ['@tiptap/core', `import { Editor } from '@tiptap/core';\nexport const x = Editor;\n`],
    ['motion', `import { motion } from 'motion/react';\nexport const x = motion;\n`],
  ])('%s imported from a screen fails, naming the file', (_label, source) => {
    const root = seedFile('apps/web/src/screens/rogue-screen.tsx', source);
    const violations = analyzeToolkitBoundary(root);
    expect(violations).toHaveLength(1);
    expect(violations[0].rule).toBe('toolkit-boundary');
    expect(violations[0].file).toBe('apps/web/src/screens/rogue-screen.tsx');
    expect(violations[0].message).toContain('apps/web/src/screens/rogue-screen.tsx');
  });

  it('the same import from another package (not just apps/web) fails too', () => {
    const root = seedFile(
      'packages/config/src/rogue.ts',
      `import { DndContext } from '@dnd-kit/core';\nexport const x = DndContext;\n`,
    );
    const violations = analyzeToolkitBoundary(root);
    expect(violations).toHaveLength(1);
    expect(violations[0].file).toBe('packages/config/src/rogue.ts');
  });

  it('the identical import from packages/ui/src is exempt — that is the sanctioned wrapper', () => {
    const root = seedFile(
      'packages/ui/src/charts/chart.tsx',
      `import { LineChart } from 'recharts';\nexport const x = LineChart;\n`,
    );
    expect(analyzeToolkitBoundary(root)).toEqual([]);
  });

  it('the identical import from packages/ui/test is exempt too — a test is not shipped runtime code', () => {
    const root = seedFile(
      'packages/ui/test/chart.dom.test.tsx',
      `import { DOMParser } from '@tiptap/pm/model';\nexport const x = DOMParser;\n`,
    );
    expect(analyzeToolkitBoundary(root)).toEqual([]);
  });

  it('a test directory belonging to a different package is NOT exempt', () => {
    const root = seedFile(
      'packages/config/test/rogue.test.ts',
      `import { DndContext } from '@dnd-kit/core';\nexport const x = DndContext;\n`,
    );
    expect(analyzeToolkitBoundary(root)).toHaveLength(1);
  });

  it('a commented-out import is not reported', () => {
    const root = seedFile(
      'apps/web/src/screens/dead-code.tsx',
      `// import { DndContext } from '@dnd-kit/core';\nexport const x = 1;\n`,
    );
    expect(analyzeToolkitBoundary(root)).toEqual([]);
  });

  it('every sanctioned library has a named owner for the violation message', () => {
    for (const owner of Object.values(TOOLKIT_LIBRARIES)) {
      expect(typeof owner).toBe('string');
      expect(owner.length).toBeGreaterThan(0);
    }
  });
});
