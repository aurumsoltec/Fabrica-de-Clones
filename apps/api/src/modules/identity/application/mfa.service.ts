import { Inject, Injectable } from '@nestjs/common';
import {
  decryptMfaSecret,
  encryptMfaSecret,
  generateTotpSecret,
  totpProvisioningUri,
  verifyTotp,
} from '@vyra/security';
import {
  InvalidTotpCodeError,
  MfaAlreadyEnrolledError,
  MfaNotEnrolledError,
  NotFoundDomainError,
} from '../domain/errors';
import { IDENTITY_UNIT_OF_WORK, type IdentityUnitOfWork } from '../domain/ports';
import { IDENTITY_CONFIG, type IdentityConfig } from './identity-config';
import { loginSucceededAudit } from './login.service';

export interface MfaEnrollmentStart {
  secret: string;
  otpauthUri: string;
}

/**
 * TOTP MFA enrolment and challenge — `security-architecture.md` §1.1, P3.03.
 *
 * Replay-safety (AC-3): `user.mfa_last_used_step` is the single source of
 * truth for "the last step index this account consumed"; every accepted code
 * advances it, and a code whose step is not strictly greater is rejected even
 * though it remains numerically valid for the rest of its window.
 */
@Injectable()
export class MfaService {
  constructor(
    @Inject(IDENTITY_UNIT_OF_WORK) private readonly uow: IdentityUnitOfWork,
    @Inject(IDENTITY_CONFIG) private readonly config: IdentityConfig,
  ) {}

  async enroll(userId: string, correlationId: string | null): Promise<MfaEnrollmentStart> {
    return this.uow.run(null, async (repos) => {
      const user = await repos.users.findById(userId);
      if (!user) throw new NotFoundDomainError('user');
      if (user.mfaEnrolled) throw new MfaAlreadyEnrolledError();

      const secret = generateTotpSecret();
      const encrypted = encryptMfaSecret(secret, this.config.mfaEncryptionKey);
      await repos.users.startMfaEnrolment(user.id, encrypted);

      await repos.audit.write({
        actorUserId: user.id,
        actorType: user.type,
        action: 'mfa_enrollment_started',
        subjectType: 'user',
        subjectId: user.id,
        tenantId: null,
        correlationId,
        metadata: {},
      });

      // AC-1 — shown once, at enrolment, and never re-displayed after
      // confirmation: the caller renders this response and discards it.
      return { secret, otpauthUri: totpProvisioningUri(secret, user.email, 'VYRA') };
    });
  }

  /** AC-2 — enrolment is confirmed by a successful challenge before MFA is marked active. */
  async confirm(
    userId: string,
    sessionHash: string,
    code: string,
    correlationId: string | null,
  ): Promise<void> {
    return this.uow.run(null, async (repos) => {
      const user = await repos.users.findById(userId);
      if (!user) throw new NotFoundDomainError('user');
      if (user.mfaEnrolled) throw new MfaAlreadyEnrolledError();
      if (!user.mfaSecretEncrypted) throw new MfaNotEnrolledError();

      const secret = decryptMfaSecret(user.mfaSecretEncrypted, this.config.mfaEncryptionKey);
      const result = verifyTotp(code, secret, this.config.totp);
      if (!result.valid || result.matchedStep === undefined) throw new InvalidTotpCodeError();

      await repos.users.confirmMfaEnrolment(user.id, result.matchedStep);
      await repos.sessions.markMfaVerified(sessionHash);

      await repos.audit.write({
        actorUserId: user.id,
        actorType: user.type,
        action: 'mfa_enrolled',
        subjectType: 'user',
        subjectId: user.id,
        tenantId: null,
        correlationId,
        metadata: {},
      });
      await repos.audit.write({ ...loginSucceededAudit(user, null), correlationId });
    });
  }

  /** AC-3 — replay of a code already consumed within its window is rejected. */
  async challenge(
    userId: string,
    sessionHash: string,
    code: string,
    correlationId: string | null,
  ): Promise<void> {
    return this.uow.run(null, async (repos) => {
      const user = await repos.users.findById(userId);
      if (!user) throw new NotFoundDomainError('user');
      if (!user.mfaEnrolled || !user.mfaSecretEncrypted) throw new MfaNotEnrolledError();

      const secret = decryptMfaSecret(user.mfaSecretEncrypted, this.config.mfaEncryptionKey);
      const result = verifyTotp(code, secret, this.config.totp);

      const lastConsumed = user.mfaLastUsedStep ?? -Infinity;
      if (!result.valid || result.matchedStep === undefined || result.matchedStep <= lastConsumed) {
        throw new InvalidTotpCodeError();
      }

      await repos.users.recordMfaConsumedStep(user.id, result.matchedStep);
      await repos.sessions.markMfaVerified(sessionHash);

      const tenantId = user.type === 'portal' ? await repos.users.portalTenantId(user.id) : null;
      await repos.audit.write({ ...loginSucceededAudit(user, tenantId), correlationId });
    });
  }
}
