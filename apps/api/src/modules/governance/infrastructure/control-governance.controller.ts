import { Controller, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { API_BASE_PATH, revokeConsentRequestSchema, type RevokeConsentRequest } from '@vyra/contracts';
import { currentCorrelationId } from '@vyra/observability';
import { authenticatedRoute } from '@vyra/security';
import { AppError } from '../../../common/errors/app-error';
import { ContractBody } from '../../../common/pipes/contract';
import { Guard } from '../../../common/guards/route-guard.decorator';
import { CurrentActor, type CurrentActor as CurrentActorType } from '../../../common/auth/current-actor.decorator';
import { RevocationService } from '../application/revocation.service';
import { mapGovernanceError } from './error-mapping';

/**
 * `POST /control/consents/{id}/revoke` — `api-contracts.md` §5: SUPER_ADMIN,
 * audited, MFA required (P5.06). Acts across tenants, so — like every other
 * `/control/*` route — the tenant is explicit in the body, never implied by
 * the caller's own session.
 */
@Controller(`${API_BASE_PATH}/control/consents`)
export class ControlGovernanceController {
  constructor(@Inject(RevocationService) private readonly revocation: RevocationService) {}

  @Post(':id/revoke')
  @HttpCode(200)
  @Guard(
    authenticatedRoute(['SUPER_ADMIN'], {
      requireMfa: true,
      note: 'api-contracts.md §5 — audited; ADR-0024 revocation is irreversible.',
    }),
  )
  async revoke(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') consentId: string,
    @ContractBody(revokeConsentRequestSchema) body: RevokeConsentRequest,
  ) {
    if (!body.tenantId) {
      throw AppError.validationFailed([{ pointer: '/tenantId', reason: 'required on the control revocation path' }]);
    }
    try {
      const result = await this.revocation.revoke(
        body.tenantId,
        { userId: actor.userId, type: actor.type },
        consentId,
        body.reason,
        currentCorrelationId() ?? null,
      );
      return {
        consentId: result.consent.id,
        revokedAt: result.consent.revokedAt?.toISOString() ?? null,
        propagationState: result.propagationState,
        twin: result.twin,
        voice: result.voice,
      };
    } catch (error) {
      mapGovernanceError(error);
    }
  }
}
