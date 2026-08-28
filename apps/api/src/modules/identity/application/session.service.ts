import { Inject, Injectable } from '@nestjs/common';
import type { Role } from '@vyra/contracts';
import { hashSessionToken } from '@vyra/security';
import { SessionInvalidError, ObjectScopeMismatchError } from '../domain/errors';
import { assertSessionUsable } from '../domain/session-policy';
import {
  IDENTITY_UNIT_OF_WORK,
  type IdentityUnitOfWork,
  type SessionRecord,
  type UserRecord,
} from '../domain/ports';
import { IDENTITY_CONFIG, type IdentityConfig } from './identity-config';

export interface ResolvedSession {
  session: SessionRecord;
  user: UserRecord;
  /**
   * The role token(s) this session may act under, for `RolesGuard`. An
   * internal user carries exactly their `internal_role`; a portal-type user
   * always carries `portal_user` (MVP: implied by `type = 'portal'`, since
   * every portal user's membership row holds that single value).
   *
   * `identity_owner` is deliberately **not** computed here even though
   * `UserRepository.hasIdentityOwnerGrant` exists (P3.06 AC-5's distinct
   * grant): no route in this epic guards on it, and checking it correctly
   * requires a tenant-scoped transaction (the grant's RLS policy is the
   * ordinary tenant-only shape, unlike `session`'s widened one), which the
   * platform-scoped resolution path this method runs under cannot provide.
   * A future epic that adds an `identity_owner`-guarded route resolves it in
   * its own tenant-scoped call, the same way `portalTenantId` already is.
   */
  roles: readonly Role[];
}

/**
 * Session lifecycle use cases — ADR-0005, P3.02.
 *
 * `resolveAndTouch` is the primitive `SessionGuard` calls on every request
 * (P3.02 AC-2): it resolves the session server-side, honours the revocation
 * marker and expiry with no cache window (AC-3), and advances `last_seen_at`.
 */
@Injectable()
export class SessionService {
  constructor(
    @Inject(IDENTITY_UNIT_OF_WORK) private readonly uow: IdentityUnitOfWork,
    @Inject(IDENTITY_CONFIG) private readonly config: IdentityConfig,
  ) {}

  async resolveAndTouch(rawToken: string): Promise<ResolvedSession> {
    const hash = hashSessionToken(rawToken);
    // Platform scope: the tenant is not known until the session itself is
    // read — this is the trust root, not a downstream consumer of tenant
    // context (migration 0005).
    return this.uow.run(null, async (repos) => {
      const session = await repos.sessions.findByHash(hash);
      if (!session) throw new SessionInvalidError('not_found');

      assertSessionUsable(session, new Date(), this.config.sessionTimeouts);

      const user = await repos.users.findById(session.userId);
      if (!user) throw new SessionInvalidError('not_found');

      await repos.sessions.touchLastSeen(hash);
      const roles: Role[] = user.type === 'internal' && user.internalRole ? [user.internalRole] : ['portal_user'];
      return { session, user, roles };
    });
  }

  async logout(rawToken: string): Promise<void> {
    const hash = hashSessionToken(rawToken);
    await this.uow.run(null, async (repos) => {
      const session = await repos.sessions.findByHash(hash);
      if (!session) return; // idempotent — logging out twice is a no-op
      await repos.sessions.revoke(hash);
      await repos.audit.write({
        actorUserId: session.userId,
        actorType: (await repos.users.findById(session.userId))?.type ?? 'portal',
        action: 'logout',
        subjectType: 'session',
        subjectId: hash,
        tenantId: session.tenantId,
        correlationId: null,
        metadata: {},
      });
    });
  }

  /** The caller's own active sessions (self-service, P3.02). */
  async listOwn(userId: string): Promise<SessionRecord[]> {
    return this.uow.run(null, (repos) => repos.sessions.listActiveForUser(userId));
  }

  /**
   * Revoke one of the caller's own sessions by id (P3.02 — "sessions I can
   * kill immediately"). `api-contracts.md` §2 object-scope: a session that
   * exists but belongs to someone else renders `404`, not `403`.
   */
  async revokeOwn(userId: string, targetSessionHash: string): Promise<void> {
    await this.uow.run(null, async (repos) => {
      const session = await repos.sessions.findByHash(targetSessionHash);
      if (!session || session.userId !== userId) throw new ObjectScopeMismatchError();
      await repos.sessions.revoke(targetSessionHash);
    });
  }
}
