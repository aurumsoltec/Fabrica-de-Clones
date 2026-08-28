import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * OAuth `state` parameter — `social-publishing.md` §2.2, P13.02 AC-1.
 *
 * "begins the authorization code flow with a `state` parameter bound to the
 * session." Mirrors `csrf.ts`'s signed-token shape (HMAC over a payload,
 * constant-time compared) rather than a server-side session table: the
 * payload — session id, platform, a random nonce, an issue time — travels
 * in the state value itself, so the callback verifies it against the
 * *caller's own current session* with no additional storage. A callback
 * whose `state` was signed for a different session, a different platform,
 * or has expired is rejected before any authorization code is exchanged.
 */

const HMAC_ALGORITHM = 'sha256';
/** AC-1's binding window — long enough for a real OAuth consent screen, short enough to bound replay. */
const DEFAULT_MAX_AGE_MS = 10 * 60 * 1000;

export interface OAuthStatePayload {
  sessionId: string;
  platform: string;
  nonce: string;
  issuedAt: number;
}

function encodePayload(payload: OAuthStatePayload): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function sign(encodedPayload: string, secret: Buffer): string {
  return createHmac(HMAC_ALGORITHM, secret).update(encodedPayload, 'utf8').digest('base64url');
}

/** Builds a signed `state` value bound to `sessionId` and `platform`. */
export function createOAuthState(input: { sessionId: string; platform: string }, secret: Buffer): string {
  const payload: OAuthStatePayload = {
    sessionId: input.sessionId,
    platform: input.platform,
    nonce: randomBytes(16).toString('hex'),
    issuedAt: Date.now(),
  };
  const encodedPayload = encodePayload(payload);
  return `${encodedPayload}.${sign(encodedPayload, secret)}`;
}

/**
 * Verifies `state` was signed for exactly this `sessionId` + `platform`,
 * has not been tampered with, and is within `maxAgeMs` of issuance.
 */
export function verifyOAuthState(
  state: string,
  expected: { sessionId: string; platform: string },
  secret: Buffer,
  maxAgeMs: number = DEFAULT_MAX_AGE_MS,
): boolean {
  if (typeof state !== 'string' || state.length === 0) return false;
  const dot = state.indexOf('.');
  if (dot === -1) return false;
  const encodedPayload = state.slice(0, dot);
  const presentedSignature = state.slice(dot + 1);

  const expectedSignature = sign(encodedPayload, secret);
  const a = Buffer.from(presentedSignature, 'utf8');
  const b = Buffer.from(expectedSignature, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;

  let payload: OAuthStatePayload;
  try {
    payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as OAuthStatePayload;
  } catch {
    return false;
  }

  if (payload.sessionId !== expected.sessionId) return false;
  if (payload.platform !== expected.platform) return false;
  if (typeof payload.issuedAt !== 'number') return false;
  if (Date.now() - payload.issuedAt > maxAgeMs) return false;

  return true;
}
