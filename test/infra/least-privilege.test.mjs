import { describe, it, expect } from 'vitest';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkLeastPrivilege } from '../../scripts/infra/check-least-privilege.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, 'fixtures');
const REPO_ROOT = join(HERE, '..', '..');

describe('P17.07 AC-3 — no unjustified wildcard Action/Resource', () => {
  it('EX-P17-18: a seeded wildcard statement fails', () => {
    const { ok, violations } = checkLeastPrivilege(join(FIXTURES, 'least-privilege-violation'));
    expect(ok).toBe(false);
    expect(violations.length).toBeGreaterThan(0);
  });

  it('the real infra/ tree is green (ecr:GetAuthorizationToken and KMS key policies are the only justified exceptions)', () => {
    const { ok, violations } = checkLeastPrivilege(join(REPO_ROOT, 'infra'));
    expect(ok, JSON.stringify(violations)).toBe(true);
  });
});
