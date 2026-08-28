import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';

/**
 * Opaque session tokens — ADR-0005, `security-architecture.md` §1, P3.02.
 *
 * "Session token: 256-bit CSPRNG value. Stored **hashed** (SHA-256) in
 * `session`; the plaintext exists only in the cookie."
 *
 * The raw token never reaches persistence and the hash never reaches the
 * client: `generateSessionToken` gives the caller both halves once, at
 * creation, and every later lookup goes in through `hashSessionToken` only.
 */

const RAW_BYTES = 32; // 256 bits

export interface SessionToken {
  /** Lives only in the cookie. Never logged, never persisted. */
  raw: string;
  /** Persisted as `session.id` (`database-schema.md` §3.1). */
  hash: string;
}

export function generateSessionToken(): SessionToken {
  const raw = randomBytes(RAW_BYTES).toString('base64url');
  return { raw, hash: hashSessionToken(raw) };
}

export function hashSessionToken(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

/**
 * Constant-time comparison of two session-token hashes.
 *
 * Hashes are looked up by primary key in practice (so timing on the DB read
 * itself is not attacker-controlled), but comparing the resolved row's id
 * against the presented hash still goes through this rather than `===`, so no
 * call site has to reason about it case by case.
 */
export function sessionTokensEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}
