import { describe, expect, it } from 'vitest';
import { generateSessionToken, hashSessionToken, sessionTokensEqual } from '../src/session-token';

/** P3.02 — opaque session tokens (ADR-0005). */

describe('generateSessionToken', () => {
  it('produces a raw token and its SHA-256 hash', () => {
    const { raw, hash } = generateSessionToken();
    expect(raw).toMatch(/^[A-Za-z0-9_-]+$/); // base64url
    expect(hash).toBe(hashSessionToken(raw));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('never derives the raw token from the hash (opaque, one-way)', () => {
    const { raw, hash } = generateSessionToken();
    expect(hash).not.toContain(raw);
  });

  it('generates cryptographically distinct tokens', () => {
    const tokens = new Set(Array.from({ length: 50 }, () => generateSessionToken().raw));
    expect(tokens.size).toBe(50);
  });

  it('is at least 256 bits of entropy (32 raw bytes, base64url-encoded)', () => {
    const { raw } = generateSessionToken();
    // base64url of 32 bytes is 43 chars (no padding).
    expect(raw.length).toBeGreaterThanOrEqual(43);
  });
});

describe('sessionTokensEqual', () => {
  it('is true for identical hashes', () => {
    const { hash } = generateSessionToken();
    expect(sessionTokensEqual(hash, hash)).toBe(true);
  });

  it('is false for different hashes', () => {
    const a = generateSessionToken().hash;
    const b = generateSessionToken().hash;
    expect(sessionTokensEqual(a, b)).toBe(false);
  });

  it('is false when lengths differ, without throwing', () => {
    expect(sessionTokensEqual('abc', 'abcd')).toBe(false);
  });
});
