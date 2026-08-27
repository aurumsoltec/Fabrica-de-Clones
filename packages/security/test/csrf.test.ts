import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { csrfTokenFor, isUnsafeMethod, verifyCsrfToken } from '../src/csrf';

/** P3.05 — CSRF protection (`security-architecture.md` §1.3). */

const SECRET = randomBytes(32);

describe('csrfTokenFor / verifyCsrfToken', () => {
  it('is deterministic per (sessionId, secret)', () => {
    const a = csrfTokenFor('session-1', SECRET);
    const b = csrfTokenFor('session-1', SECRET);
    expect(a).toBe(b);
  });

  it('differs per session id', () => {
    expect(csrfTokenFor('session-1', SECRET)).not.toBe(csrfTokenFor('session-2', SECRET));
  });

  it('differs per secret', () => {
    const otherSecret = randomBytes(32);
    expect(csrfTokenFor('session-1', SECRET)).not.toBe(csrfTokenFor('session-1', otherSecret));
  });

  it('EX-P3-05a: a valid token for the session verifies', () => {
    const token = csrfTokenFor('session-1', SECRET);
    expect(verifyCsrfToken(token, 'session-1', SECRET)).toBe(true);
  });

  it('a missing token is rejected', () => {
    expect(verifyCsrfToken('', 'session-1', SECRET)).toBe(false);
  });

  it('an invalid (garbage) token is rejected', () => {
    expect(verifyCsrfToken('not-a-real-token', 'session-1', SECRET)).toBe(false);
  });

  it("a token minted for a different session (mismatch) is rejected", () => {
    const tokenForOtherSession = csrfTokenFor('session-2', SECRET);
    expect(verifyCsrfToken(tokenForOtherSession, 'session-1', SECRET)).toBe(false);
  });
});

describe('isUnsafeMethod (P3.05 AC-1, AC-2)', () => {
  it('flags POST/PUT/PATCH/DELETE as unsafe', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'post', 'put']) {
      expect(isUnsafeMethod(method)).toBe(true);
    }
  });

  it('explicitly exempts safe methods', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS', 'get']) {
      expect(isUnsafeMethod(method)).toBe(false);
    }
  });
});
