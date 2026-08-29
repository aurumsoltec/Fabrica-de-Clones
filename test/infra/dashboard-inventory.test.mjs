import { describe, it, expect } from 'vitest';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDashboardInventory, extractMetricCatalogNames, OBSERVABILITY_MD_DASHBOARDS } from '../../scripts/infra/lib/dashboard-inventory.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, 'fixtures');
const REPO_ROOT = join(HERE, '..', '..');

describe('P16.08 AC-1 — all six observability.md §5 dashboards exist', () => {
  it('EX — only one of six dashboards defined fails', () => {
    const { ok, violations } = checkDashboardInventory(join(FIXTURES, 'dashboard-inventory-missing'), REPO_ROOT);
    expect(ok).toBe(false);
    expect(violations.some((v) => v.includes('"governance"'))).toBe(true);
  });

  it('AC-2 — EX a widget referencing an undeclared metric fails', () => {
    const { ok, violations } = checkDashboardInventory(join(FIXTURES, 'dashboard-inventory-invented-metric'), REPO_ROOT);
    expect(ok).toBe(false);
    expect(violations.some((v) => v.includes('made.up.metric.count'))).toBe(true);
  });

  it('AC-4 — EX a widget with an annotations (target-line) block fails', () => {
    const { ok, violations } = checkDashboardInventory(join(FIXTURES, 'dashboard-inventory-annotation'), REPO_ROOT);
    expect(ok).toBe(false);
    expect(violations.some((v) => v.includes('annotations'))).toBe(true);
  });

  it('declares exactly six dashboards', () => {
    expect(OBSERVABILITY_MD_DASHBOARDS).toHaveLength(6);
  });

  it('the metric catalog extractor finds a non-trivial, unique name set', () => {
    const names = extractMetricCatalogNames(REPO_ROOT);
    expect(names.length).toBeGreaterThan(20);
    expect(new Set(names).size).toBe(names.length);
  });

  it('the real infra/modules/dashboards module is green', () => {
    const { ok, violations } = checkDashboardInventory(join(REPO_ROOT, 'infra', 'modules', 'dashboards'), REPO_ROOT);
    expect(ok, JSON.stringify(violations, null, 2)).toBe(true);
  });
});
