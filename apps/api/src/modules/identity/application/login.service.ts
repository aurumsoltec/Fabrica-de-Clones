import { Inject, Injectable } from '@nestjs/common';
import { emitMetric } from '@vyra/observability';
import {
  dummyHashFor,
  generateSessionToken,
  isLocked,
  needsRehash,
  recordFailedAttempt,
  clearLockout,
  verifyPassword,
  hashPassword,
  type SessionToken,
} from '@vyra/security';
import { InvalidCredentialsError, RateLimitedError } from '../domain/errors';
import { computeExpiresAt, requiresMfaGate } from '../domain/session-policy';
import { IDENTITY_UNIT_OF_WORK, type IdentityUnitOfWork, type UserRecord } from '../domain/ports';
import { METRIC_NAMESPACE } from '../../../common/metrics/metrics.tokens';
import { IDENTITY_CONFIG, type IdentityConfig } from './identity-config';

export type LoginOutcome =
  | { status: 'authenticated'; sessionToken: SessionToken }
  | { status: 'mfa_challenge_required'; sessionToken: SessionToken }
  | { status: 'mfa_enrollment_required'; sessionToken: SessionToken };

export interface LoginRequestContext {
  email: string;
  password: string;
  ip: string | null;
  userAgent: string | null;
  correlationId: string | null;
}

@Injectable()
export class LoginService {
  constructor(
    @Inject(IDENTITY_UNIT_OF_WORK) private readonly uow: IdentityUnitOfWork,
    @Inject(IDENTITY_CONFIG) private readonly config: IdentityConfig,
    @Inject(METRIC_NAMESPACE) private readonly metricNamespace: string,
  ) {}

  async login(ctx: LoginRequestContext): Promise<LoginOutcome> {
    const email = ctx.email.trim().toLowerCase();

    // AC-2 — per-IP first, so a flood never even reaches a DB lookup.
    if (ctx.ip) {
      const ipDecision = this.config.rateLimiters.perIp.consume(`ip:${ctx.ip}`);
      if (!ipDecision.allowed) throw new RateLimitedError();
    }
    const accountDecision = this.config.rateLimiters.perAccount.consume(`account:${email}`);
    if (!accountDecision.allowed) throw new RateLimitedError();

    // `TenantContext`'s `withTenant` rolls the whole transaction back if its
    // callback throws (packages/database's contract). A failed attempt's
    // counter increment — and the audit record once it crosses the lockout
    // threshold — must still commit even though the client ultimately sees a
    // denial, so the callback below *returns* a result instead of throwing;
    // the denial is thrown once, after the transaction has already committed.
    // Captured inside the transaction closure, read after commit — metric
    // emission never runs inside the transaction itself (P16.01: an emitted
    // point is an observed fact, not something a rollback should undo).
    let lockedThisAttempt = false;
    let mfaChallenged = false;

    const result = await this.uow.run(null, async (repos): Promise<LoginOutcome | 'invalid'> => {
      const user = await repos.users.findByEmail(email);

      if (!user) {
        // security-architecture.md §1.2 — uniform timing for unknown-user vs
        // wrong-password: a real Argon2id comparison still runs.
        await verifyPassword(ctx.password, await dummyHashFor(this.config.argon2));
        return 'invalid';
      }

      const now = new Date();
      const lockState = { failedAttempts: user.failedAttempts, lockedUntil: user.lockedUntil };

      if (isLocked(lockState, now)) {
        // P3.04 AC-3 — same error as a wrong password; no distinct signal.
        await verifyPassword(ctx.password, await dummyHashFor(this.config.argon2));
        return 'invalid';
      }

      const valid = await verifyPassword(ctx.password, user.passwordHash);
      if (!valid) {
        const decision = recordFailedAttempt(lockState, this.config.lockout, now);
        await repos.users.recordFailedAttempt(user.id, decision.next.failedAttempts, decision.next.lockedUntil);
        if (decision.locked && decision.next.lockedUntil !== null) {
          lockedThisAttempt = true;
          await repos.audit.write({
            actorUserId: user.id,
            actorType: user.type,
            action: 'account_locked',
            subjectType: 'user',
            subjectId: user.id,
            tenantId: null,
            correlationId: ctx.correlationId,
            metadata: { failedAttempts: decision.next.failedAttempts },
          });
        }
        return 'invalid';
      }

      // Successful credential check clears the lockout counters.
      if (user.failedAttempts > 0 || user.lockedUntil !== null) {
        const cleared = clearLockout();
        await repos.users.recordFailedAttempt(user.id, cleared.failedAttempts, cleared.lockedUntil);
      }

      // EX-P3-01a — transparent re-hash when parameters have been raised.
      if (needsRehash(user.passwordHash, this.config.argon2)) {
        const rehashed = await hashPassword(ctx.password, this.config.argon2);
        await repos.users.rehashPassword(user.id, rehashed);
      }

      const tenantId = user.type === 'portal' ? await repos.users.portalTenantId(user.id) : null;
      const mfaGate = requiresMfaGate(user);
      const sessionToken = generateSessionToken();
      const issuedAt = now;
      const expiresAt = computeExpiresAt(issuedAt, this.config.sessionTimeouts);

      await repos.sessions.create({
        hash: sessionToken.hash,
        userId: user.id,
        tenantId,
        expiresAt,
        mfaVerified: !mfaGate,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      if (!mfaGate) {
        await repos.audit.write({
          actorUserId: user.id,
          actorType: user.type,
          action: 'login_succeeded',
          subjectType: 'user',
          subjectId: user.id,
          tenantId,
          correlationId: ctx.correlationId,
          metadata: {},
        });
        return { status: 'authenticated', sessionToken };
      }

      mfaChallenged = true;
      return {
        status: user.mfaEnrolled ? 'mfa_challenge_required' : 'mfa_enrollment_required',
        sessionToken,
      };
    });

    // `observability.md` §3 auth domain — "login success/failure, lockouts,
    // MFA challenges". Never dimensioned by email/identity (AC-4).
    emitMetric('auth.login.count', 1, { outcome: result === 'invalid' ? 'failure' : 'success' }, { namespace: this.metricNamespace });
    if (lockedThisAttempt) emitMetric('auth.lockout.count', 1, {}, { namespace: this.metricNamespace });
    if (mfaChallenged) emitMetric('auth.mfa_challenge.count', 1, { outcome: 'issued' }, { namespace: this.metricNamespace });

    if (result === 'invalid') throw new InvalidCredentialsError();
    return result;
  }
}

/** Exported for the MFA use cases, which need the same "login completed" audit shape. */
export function loginSucceededAudit(user: Pick<UserRecord, 'id' | 'type'>, tenantId: string | null) {
  return {
    actorUserId: user.id,
    actorType: user.type,
    action: 'login_succeeded' as const,
    subjectType: 'user' as const,
    subjectId: user.id,
    tenantId,
    correlationId: null as string | null,
    metadata: {} as Record<string, unknown>,
  };
}
