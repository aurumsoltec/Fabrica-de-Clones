import { describe, it, expect } from 'vitest';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkNamingContract } from '../../scripts/infra/check-naming-contract.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, 'fixtures');
const REPO_ROOT = join(HERE, '..', '..');

describe('P17.02 AC-2 — an unprefixed name must be inexpressible', () => {
  it('a module accepting a raw bucket_name variable fails', () => {
    const { ok, violations } = checkNamingContract(join(FIXTURES, 'naming-violation'));
    expect(ok).toBe(false);
    expect(violations.some((v) => v.variable === 'bucket_name')).toBe(true);
  });

  it('every real module under infra/modules is green', () => {
    const { ok, violations } = checkNamingContract(join(REPO_ROOT, 'infra/modules'));
    expect(ok, JSON.stringify(violations)).toBe(true);
  });
});
