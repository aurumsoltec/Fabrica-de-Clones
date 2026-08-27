import { describe, it, expect } from 'vitest';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkS3Security } from '../../scripts/infra/check-s3-security.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, 'fixtures');
const REPO_ROOT = join(HERE, '..', '..');

describe('P17.04 AC-6 — every bucket asserts Block Public Access and SSE-KMS', () => {
  it('EX-P17-04: a bucket without Block Public Access fails', () => {
    const { ok, violations } = checkS3Security(join(FIXTURES, 's3-violation-no-bpa'));
    expect(ok).toBe(false);
    expect(violations.some((v) => v.reason.includes('public_access_block'))).toBe(true);
  });

  it('EX-P17-12: a bucket using AES256 instead of aws:kms fails', () => {
    const { ok, violations } = checkS3Security(join(FIXTURES, 's3-violation-not-kms'));
    expect(ok).toBe(false);
    expect(violations.some((v) => v.reason.includes('aws:kms'))).toBe(true);
  });

  it('a clean bucket fixture is green', () => {
    const { ok } = checkS3Security(join(FIXTURES, 's3-clean'));
    expect(ok).toBe(true);
  });

  it('the real infra/ tree is green', () => {
    const { ok, violations } = checkS3Security(join(REPO_ROOT, 'infra'));
    expect(ok, JSON.stringify(violations)).toBe(true);
  });
});
