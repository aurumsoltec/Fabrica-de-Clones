import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * CSRF protection — `security-architecture.md` §1.3, P3.05.
 *
 * "Session cookies are `SameSite=Lax`, plus a synchroniser token required on
 * all unsafe methods. `SameSite` alone is not treated as sufficient."
 *
 * Implementation: a signed double-submit token. `csrfTokenFor(sessionId)`
 * deterministically derives `HMAC-SHA256(secret, sessionId)`. The server sets
 * it as a **non**-HttpOnly cookie alongside the (HttpOnly) session cookie at
 * login, so same-origin JavaScript can read it and echo it back in the
 * `X-CSRF-Token` header on unsafe requests; a cross-origin attacker cannot
 * read a cookie set for VYRA's origin (same-origin policy), so it cannot
 * reproduce the header even though the browser attaches the session cookie
 * automatically. Deriving it from the session id rather than storing a
 * separate value means the token rotates for free whenever the session does
 * (login, MFA completion) and needs no table of its own.
 */

const HMAC_ALGORITHM = 'sha256';

export function csrfTokenFor(sessionId: string, secret: Buffer): string {
  return createHmac(HMAC_ALGORITHM, secret).update(sessionId, 'utf8').digest('hex');
}

/** Constant-time verification that `presented` is the token for `sessionId`. */
export function verifyCsrfToken(presented: string, sessionId: string, secret: Buffer): boolean {
  if (typeof presented !== 'string' || presented.length === 0) return false;
  const expected = csrfTokenFor(sessionId, secret);
  const a = Buffer.from(presented, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** HTTP methods that mutate state and therefore require the CSRF token (§1.3). */
export const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export const isUnsafeMethod = (method: string): boolean => UNSAFE_METHODS.has(method.toUpperCase());
