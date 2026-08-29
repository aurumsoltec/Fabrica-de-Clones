/**
 * P24.07/§34 conformance — every Studio blueprint has an implemented
 * loading, empty, error and denied state. Mirrors
 * `control-blueprint-coverage.test.mjs` (P23.09); Studio previously had no
 * loading.tsx anywhere (P22.11 never checked for one) — P24.07 closed that
 * gap with `StudioLoadingSkeleton` and a `loading.tsx` per route.
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';
import { analyzeStudioBlueprintCoverage, STUDIO_BLUEPRINTS } from '../../scripts/fitness/lib/studio-blueprint-coverage.mjs';

const REPO_ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

describe('the real repository — every Studio blueprint is covered', () => {
  it('has zero violations across all fourteen blueprints', () => {
    const { violations } = analyzeStudioBlueprintCoverage(REPO_ROOT);
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  });

  it('enumerates all fourteen blueprints', () => {
    const { results } = analyzeStudioBlueprintCoverage(REPO_ROOT);
    expect(results).toHaveLength(14);
    expect(results.every((r) => r.pageExists)).toBe(true);
  });
});

describe('a seeded Studio route missing a state fails CI, naming the route', () => {
  it('a page with no routeGuard, no EmptyState, no ErrorState and no loading.tsx fails on every axis', () => {
    const root = mkdtempSync(join(tmpdir(), 'vyra-p24-studio-blueprint-'));
    temporary.push(root);
    cpSync(join(REPO_ROOT, 'apps', 'web', 'src', 'app'), join(root, 'apps', 'web', 'src', 'app'), { recursive: true });
    // `studio-knowledge-trace` has no sibling files (STUDIO_BLUEPRINTS), so
    // blanking its page alone — no untouched sibling can smuggle in real
    // error/empty evidence the way it would for a blueprint with siblings.
    const rogueDir = join(root, 'apps', 'web', 'src', 'app', 'studio', 'knowledge', 'trace');
    mkdirSync(rogueDir, { recursive: true });
    writeFileSync(
      join(rogueDir, 'page.tsx'),
      `export default function StudioKnowledgeTracePage() { return <div>nothing</div>; }\n`,
    );
    rmSync(join(rogueDir, 'loading.tsx'), { force: true });

    const { violations } = analyzeStudioBlueprintCoverage(root);
    const traceViolations = violations.filter((v) => v.id === 'studio-knowledge-trace');
    expect(traceViolations.length).toBeGreaterThanOrEqual(4);
    expect(traceViolations.map((v) => v.message).join('\n')).toContain('studio/knowledge/trace/page.tsx');
    expect(traceViolations.some((v) => v.message.includes('denied'))).toBe(true);
    expect(traceViolations.some((v) => v.message.includes('empty'))).toBe(true);
    expect(traceViolations.some((v) => v.message.includes('error'))).toBe(true);
    expect(traceViolations.some((v) => v.message.includes('loading'))).toBe(true);
  });

  it('a blueprint whose page does not exist at all fails immediately, naming the missing file', () => {
    const root = mkdtempSync(join(tmpdir(), 'vyra-p24-studio-blueprint-missing-'));
    temporary.push(root);
    const { violations } = analyzeStudioBlueprintCoverage(root);
    expect(violations.length).toBe(STUDIO_BLUEPRINTS.length);
    expect(violations[0].message).toContain('page does not exist');
  });
});
