import { describe, it, expect } from 'vitest';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSeparation } from '../../scripts/infra/check-separation.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, 'fixtures');
const REPO_ROOT = join(HERE, '..', '..');

describe('NFR-12 / P17.02 AC-3 — no shared module hardcodes an environment', () => {
  it('EX-P17-03: a module hardcoding vyra-production-media fails, naming both environments', () => {
    const { ok, violations } = checkSeparation(join(FIXTURES, 'separation-violation'));
    expect(ok).toBe(false);
    expect(violations.some((v) => v.hardcodedEnv === 'production' && v.otherEnv === 'staging')).toBe(true);
    expect(violations.some((v) => v.hardcodedEnv === 'production' && v.otherEnv === 'development')).toBe(true);
  });

  it('every real module under infra/modules is green', () => {
    const { ok, violations } = checkSeparation(join(REPO_ROOT, 'infra/modules'));
    expect(ok, JSON.stringify(violations)).toBe(true);
  });
});
