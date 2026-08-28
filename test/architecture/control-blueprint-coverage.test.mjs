/**
 * P23.09 AC-6/AC-7 (§34 conformance) — every Control blueprint has an
 * implemented loading, empty, error and denied state.
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';
import { analyzeControlBlueprintCoverage, CONTROL_BLUEPRINTS } from '../../scripts/fitness/lib/control-blueprint-coverage.mjs';

const REPO_ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

describe('the real repository — every Control blueprint is covered', () => {
  it('has zero violations across all eleven blueprints', () => {
    const { violations } = analyzeControlBlueprintCoverage(REPO_ROOT);
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  });

  it('enumerates all eleven blueprints', () => {
    const { results } = analyzeControlBlueprintCoverage(REPO_ROOT);
    expect(results).toHaveLength(11);
    expect(results.every((r) => r.pageExists)).toBe(true);
  });
});

describe('EX-P23-23 (seeded) — a Control route missing a state fails CI, naming the route', () => {
  it('a page with no routeGuard, no EmptyState, no ErrorState and no loading.tsx fails on every axis', () => {
    const root = mkdtempSync(join(tmpdir(), 'vyra-p23-blueprint-'));
    temporary.push(root);
    // Copy the real tree, then blank out one blueprint's page to a minimal, uncovered stub.
    cpSync(join(REPO_ROOT, 'apps', 'web', 'src', 'app'), join(root, 'apps', 'web', 'src', 'app'), { recursive: true });
    const rogueDir = join(root, 'apps', 'web', 'src', 'app', 'control', 'status');
    mkdirSync(rogueDir, { recursive: true });
    writeFileSync(
      join(rogueDir, 'page.tsx'),
      `export default function ControlStatusPage() { return <div>nothing</div>; }\n`,
    );
    rmSync(join(rogueDir, 'loading.tsx'), { force: true });

    const { violations } = analyzeControlBlueprintCoverage(root);
    const statusViolations = violations.filter((v) => v.id === 'control-status');
    expect(statusViolations.length).toBeGreaterThanOrEqual(4);
    expect(statusViolations.map((v) => v.message).join('\n')).toContain('control/status/page.tsx');
    expect(statusViolations.some((v) => v.message.includes('denied'))).toBe(true);
    expect(statusViolations.some((v) => v.message.includes('empty'))).toBe(true);
    expect(statusViolations.some((v) => v.message.includes('error'))).toBe(true);
    expect(statusViolations.some((v) => v.message.includes('loading'))).toBe(true);
  });

  it('a blueprint whose page does not exist at all fails immediately, naming the missing file', () => {
    const root = mkdtempSync(join(tmpdir(), 'vyra-p23-blueprint-missing-'));
    temporary.push(root);
    const { violations } = analyzeControlBlueprintCoverage(root);
    expect(violations.length).toBe(CONTROL_BLUEPRINTS.length);
    expect(violations[0].message).toContain('page does not exist');
  });
});
