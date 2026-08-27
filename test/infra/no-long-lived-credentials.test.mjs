import { describe, it, expect } from 'vitest';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkNoLongLivedCredentials } from '../../scripts/infra/check-no-long-lived-credentials.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, 'fixtures');
const REPO_ROOT = join(HERE, '..', '..');

describe('P17.01 AC-3 / cicd.md §6 — no long-lived AWS credential', () => {
  it('a seeded static access key fails', () => {
    const { ok, violations } = checkNoLongLivedCredentials([join(FIXTURES, 'credentials-violation')]);
    expect(ok).toBe(false);
    expect(violations.length).toBeGreaterThan(0);
  });

  it('the real infra/ tree and workflows are green', () => {
    const { ok, violations } = checkNoLongLivedCredentials([join(REPO_ROOT, 'infra'), join(REPO_ROOT, '.github/workflows')]);
    expect(ok, JSON.stringify(violations)).toBe(true);
  });
});
