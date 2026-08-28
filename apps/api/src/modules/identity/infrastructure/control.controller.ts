import { Controller, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { API_BASE_PATH, roleChangeRequestSchema, type RoleChangeRequest } from '@vyra/contracts';
import { currentCorrelationId } from '@vyra/observability';
import { authenticatedRoute } from '@vyra/security';
import { ContractBody } from '../../../common/pipes/contract';
import { ControlService } from '../application/control.service';
import { type ResolvedSession } from '../application/session.service';
import { CurrentSession } from './current-session.decorator';
import { mapIdentityError } from './error-mapping';
import { Guard } from '../../../common/guards/route-guard.decorator';

/**
 * `POST /api/v1/control/*` — administration (`api-contracts.md` §5).
 *
 * `SessionGuard` and `CsrfGuard` are bound globally as `APP_GUARD`
 * (`identity.module.ts`). Every route here is `SUPER_ADMIN`-or-narrower,
 * `requireMfa: true`, and audited (P3.08 AC-1). `requireMfa` is redundant
 * with the session-wide MFA gate `SessionGuard` already enforces for every
 * non-bootstrap route, but is declared explicitly so the route manifest
 * documents the requirement per-route rather than relying on a reader
 * knowing the session-wide rule.
 */
@Controller(`${API_BASE_PATH}/control`)
export class ControlController {
  // Explicitly `@Inject`-ed even though there is only one parameter: esbuild's
  // `emitDecoratorMetadata` (the transform vitest/tsx use) was observed to
  // fail to emit `design:paramtypes` reliably even for a single undecorated
  // constructor parameter in this environment, which left Nest's DI silently
  // injecting `undefined` instead of raising the usual "cannot resolve
  // dependency" boot error. Every parameter, everywhere in this module, is
  // now explicit rather than relying on type reflection.
  constructor(@Inject(ControlService) private readonly control: ControlService) {}

  /** `api-contracts.md` §5 — `POST /control/users/{id}/roles`. */
  @Post('users/:id/roles')
  @HttpCode(204)
  @Guard(authenticatedRoute(['SUPER_ADMIN'], { requireMfa: true, note: 'api-contracts.md §5, audited.' }))
  async changeRole(
    @CurrentSession() actor: ResolvedSession,
    @Param('id') targetUserId: string,
    @ContractBody(roleChangeRequestSchema) body: RoleChangeRequest,
  ): Promise<void> {
    try {
      await this.control.changeRole(
        { userId: actor.user.id, type: actor.user.type },
        targetUserId,
        body.internalRole,
        currentCorrelationId() ?? null,
      );
    } catch (error) {
      mapIdentityError(error);
    }
  }

  /** EX-P3-01 — administrator revocation. SUPER_ADMIN and ADMIN, audited, MFA required. */
  @Post('users/:id/sessions/revoke')
  @HttpCode(204)
  @Guard(
    authenticatedRoute(['SUPER_ADMIN', 'ADMIN'], {
      requireMfa: true,
      note: 'EX-P3-01 — the holder is rejected on the next request.',
    }),
  )
  async revokeSessions(
    @CurrentSession() actor: ResolvedSession,
    @Param('id') targetUserId: string,
  ): Promise<void> {
    try {
      await this.control.revokeAllSessionsForUser(
        { userId: actor.user.id, type: actor.user.type },
        targetUserId,
        currentCorrelationId() ?? null,
      );
    } catch (error) {
      mapIdentityError(error);
    }
  }
}
