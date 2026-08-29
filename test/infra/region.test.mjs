import { describe, it, expect } from 'vitest';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkRegion } from '../../scripts/infra/check-region.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, 'fixtures');
const REPO_ROOT = join(HERE, '..', '..');

describe('ADR-0019 / P17.02 AC-6 — region check', () => {
  it('EX-P17-09: a resource in us-west-2 fails naming the region', () => {
    const { ok, violations } = checkRegion(join(FIXTURES, 'region-violation'));
    expect(ok).toBe(false);
    expect(violations.some((v) => v.region === 'us-west-2')).toBe(true);
  });

  it('us-east-1 is accepted only next to the us_east_1 provider alias', () => {
    const { ok } = checkRegion(join(FIXTURES, 'region-clean'));
    expect(ok).toBe(true);
  });

  it('the real infra/ tree is green', () => {
    const { ok, violations } = checkRegion(join(REPO_ROOT, 'infra'));
    expect(ok, JSON.stringify(violations)).toBe(true);
  });
});
