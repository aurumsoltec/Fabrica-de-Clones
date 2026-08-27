import { isMfaMandatory, type InternalRole } from '@vyra/security';
import { SessionInvalidError, ObjectScopeMismatchError } from './errors';
import type { SessionRecord, UserRecord } from './ports';

/**
 * Pure session-lifecycle decisions (ADR-0005, `security-architecture.md` §1,
 * P3.02). No I/O — the repository layer supplies records, this module decides
 * what they mean.
 */

export interface SessionTimeouts {
  idleTimeoutMs: number;
  absoluteTimeoutMs: number;
}

export const computeExpiresAt = (issuedAt: Date, timeouts: SessionTimeouts): Date =>
  new Date(issuedAt.getTime() + timeouts.absoluteTimeoutMs);

/**
 * Whether `session` is usable *right now* — P3.02 AC-2/AC-3: revoked and
 * expired sessions are rejected on the very next request, with no cache
 * window. Idle timeout is enforced the same way, from `lastSeenAt`.
 *
 * Throws rather than returning a boolean: every call site must decide, and a
 * thrown `SessionInvalidError` carries which check failed, useful for FF-23's
 * "revoked session rejected" and "expired session rejected" assertions.
 */
export function assertSessionUsable(
  session: SessionRecord,
  now: Date,
  timeouts: SessionTimeouts,
): void {
  if (session.revokedAt !== null) throw new SessionInvalidError('revoked');
  if (session.expiresAt.getTime() <= now.getTime()) throw new SessionInvalidError('expired');
  if (now.getTime() - session.lastSeenAt.getTime() > timeouts.idleTimeoutMs) {
    throw new SessionInvalidError('expired');
  }
}

/**
 * Whether a freshly authenticated session must start MFA-gated
 * (`mfa_verified = false`) rather than fully active —
 * `security-architecture.md` §1.1, I-ID2.
 *
 * `true` when the user is already MFA-enrolled (a challenge is owed before
 * the session is trusted) **or** holds an MFA-mandatory role and has not yet
 * enrolled (enrolment itself is then the only reachable action).
 */
export function requiresMfaGate(user: Pick<UserRecord, 'mfaEnrolled' | 'internalRole'>): boolean {
  if (user.mfaEnrolled) return true;
  if (user.internalRole !== null && isMfaMandatory(user.internalRole as InternalRole)) return true;
  return false;
}

/**
 * `api-contracts.md` §2 — object-level authorization: the target's
 * `tenant_id` must match the session's tenant context; mismatch is `404`
 * (existence disclosure, never `403`).
 */
export function assertTenantScope(sessionTenantId: string | null, objectTenantId: string): void {
  if (sessionTenantId !== objectTenantId) throw new ObjectScopeMismatchError();
}
