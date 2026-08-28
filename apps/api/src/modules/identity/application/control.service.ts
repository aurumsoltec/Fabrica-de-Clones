import { Inject, Injectable } from '@nestjs/common';
import type { InternalRole } from '@vyra/contracts';
import { NotFoundDomainError } from '../domain/errors';
import { IDENTITY_UNIT_OF_WORK, type IdentityUnitOfWork } from '../domain/ports';

export interface ControlActor {
  userId: string;
  type: 'portal' | 'internal';
}

/**
 * Control-only, audited administrative actions (`api-contracts.md` §5).
 *
 * Every mutation here writes an audit record in the same transaction
 * (P3.08 AC-3) and is reachable only through a route guarded to `SUPER_ADMIN`
 * (and, for session revocation, `ADMIN` too) with `requireMfa: true` — the
 * route manifest (P3.07) and the class 6 matrix (P3.09) are what make that a
 * checked property rather than a convention.
 */
@Injectable()
export class ControlService {
  constructor(@Inject(IDENTITY_UNIT_OF_WORK) private readonly uow: IdentityUnitOfWork) {}

  /** `POST /control/users/{id}/roles` — SUPER_ADMIN, audited, MFA required. */
  async changeRole(
    actor: ControlActor,
    targetUserId: string,
    newRole: InternalRole,
    correlationId: string | null,
  ): Promise<void> {
    await this.uow.run(null, async (repos) => {
      const target = await repos.users.findById(targetUserId);
      if (!target || target.type !== 'internal') throw new NotFoundDomainError('user');

      const before = target.internalRole;
      await repos.users.setInternalRole(target.id, newRole);

      await repos.audit.write({
        actorUserId: actor.userId,
        actorType: actor.type,
        action: 'role_changed',
        subjectType: 'user',
        subjectId: target.id,
        tenantId: null,
        correlationId,
        metadata: { before, after: newRole },
      });
    });
  }

  /**
   * EX-P3-01 — "GIVEN a session revoked by an administrator, WHEN the holder
   * issues the next request, THEN it is rejected." SUPER_ADMIN and ADMIN,
   * audited, MFA required.
   */
  async revokeAllSessionsForUser(
    actor: ControlActor,
    targetUserId: string,
    correlationId: string | null,
  ): Promise<number> {
    return this.uow.run(null, async (repos) => {
      const target = await repos.users.findById(targetUserId);
      if (!target) throw new NotFoundDomainError('user');

      const count = await repos.sessions.revokeAllForUser(target.id);

      await repos.audit.write({
        actorUserId: actor.userId,
        actorType: actor.type,
        action: 'session_revoked',
        subjectType: 'user',
        subjectId: target.id,
        tenantId: null,
        correlationId,
        metadata: { revokedCount: count },
      });

      return count;
    });
  }
}
