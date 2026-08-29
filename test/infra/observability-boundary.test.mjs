import { describe, it, expect } from 'vitest';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkObservabilityBoundary } from '../../scripts/infra/check-observability-boundary.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, 'fixtures');
const REPO_ROOT = join(HERE, '..', '..');

describe('P17.12 AC-5 / NG2 — no alarm or dashboard resource in P17', () => {
  it('EX-P17-29: a seeded alarm resource fails', () => {
    const { ok, violations } = checkObservabilityBoundary(join(FIXTURES, 'observability-violation'));
    expect(ok).toBe(false);
    expect(violations.some((v) => v.type === 'aws_cloudwatch_metric_alarm')).toBe(true);
  });

  it('the real infra/modules/observability substrate is green', () => {
    const { ok, violations } = checkObservabilityBoundary(join(REPO_ROOT, 'infra', 'modules', 'observability'));
    expect(ok, JSON.stringify(violations)).toBe(true);
  });
});
