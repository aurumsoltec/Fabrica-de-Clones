import { describe, expect, it } from 'vitest';
import {
  OWASP_MINIMUM_ARGON2_PARAMS,
  dummyHashFor,
  hashPassword,
  needsRehash,
  parseArgon2Params,
  verifyPassword,
} from '../src/password-hash';

/** P3.01 — Argon2id credential storage. Unit + class 13 gate. */

describe('hashPassword / verifyPassword (P3.01 AC-1, AC-2)', () => {
  it('produces an argon2id-encoded hash carrying the parameters used', async () => {
    const hash = await hashPassword('Correct Horse Battery Staple 9!', OWASP_MINIMUM_ARGON2_PARAMS);
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=47104,t=1,p=1\$/);
  });

  it('verifies a correct password and rejects an incorrect one', async () => {
    const hash = await hashPassword('correct-password-1', OWASP_MINIMUM_ARGON2_PARAMS);
    await expect(verifyPassword('correct-password-1', hash)).resolves.toBe(true);
    await expect(verifyPassword('wrong-password', hash)).resolves.toBe(false);
  });

  it('never returns the plaintext anywhere in the hash', async () => {
    const plaintext = 'unmistakable-plaintext-marker-7f3a';
    const hash = await hashPassword(plaintext, OWASP_MINIMUM_ARGON2_PARAMS);
    expect(hash).not.toContain(plaintext);
  });

  it('rejects rather than throws on a malformed stored hash', async () => {
    await expect(verifyPassword('anything', 'not-a-real-hash')).resolves.toBe(false);
  });

  it('two hashes of the same password differ (random salt)', async () => {
    const a = await hashPassword('same-password', OWASP_MINIMUM_ARGON2_PARAMS);
    const b = await hashPassword('same-password', OWASP_MINIMUM_ARGON2_PARAMS);
    expect(a).not.toBe(b);
  });
});

describe('parseArgon2Params / needsRehash (EX-P3-01a)', () => {
  it('parses the parameters embedded in the stored hash', async () => {
    const hash = await hashPassword('x', { memoryCostKib: 19_456, timeCost: 2, parallelism: 1 });
    expect(parseArgon2Params(hash)).toEqual({ memoryCostKib: 19_456, timeCost: 2, parallelism: 1 });
  });

  it('returns null for a non-argon2id string', () => {
    expect(parseArgon2Params('$2b$10$abcdefg')).toBeNull();
  });

  it('flags a hash produced under weaker parameters for re-hash', async () => {
    const weak = await hashPassword('x', { memoryCostKib: 19_456, timeCost: 1, parallelism: 1 });
    expect(needsRehash(weak, OWASP_MINIMUM_ARGON2_PARAMS)).toBe(true);
  });

  it('does not flag a hash already at or above the current parameters', async () => {
    const strong = await hashPassword('x', OWASP_MINIMUM_ARGON2_PARAMS);
    expect(needsRehash(strong, OWASP_MINIMUM_ARGON2_PARAMS)).toBe(false);
  });
});

describe('dummyHashFor (timing equalisation, security-architecture.md §1.2)', () => {
  it('produces a stable, real argon2id hash usable by verifyPassword', async () => {
    const dummy = await dummyHashFor(OWASP_MINIMUM_ARGON2_PARAMS);
    expect(dummy).toMatch(/^\$argon2id\$/);
    // Verifying against it always fails (no caller can know the placeholder),
    // but it must fail via the real comparison path, not a shortcut.
    await expect(verifyPassword('guess', dummy)).resolves.toBe(false);
  });

  it('is cached per parameter set rather than re-hashed every call', async () => {
    const a = await dummyHashFor(OWASP_MINIMUM_ARGON2_PARAMS);
    const b = await dummyHashFor(OWASP_MINIMUM_ARGON2_PARAMS);
    expect(a).toBe(b);
  });
});
