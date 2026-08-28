import { Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { API_BASE_PATH, consentStatusSchema, revokeConsentRequestSchema, type RevokeConsentRequest } from '@vyra/contracts';
import { currentCorrelationId } from '@vyra/observability';
import { authenticatedRoute } from '@vyra/security';
import { ContractBody } from '../../../common/pipes/contract';
import { Guard } from '../../../common/guards/route-guard.decorator';
import { CurrentActor, type CurrentActor as CurrentActorType } from '../../../common/auth/current-actor.decorator';
import { AppError } from '../../../common/errors/app-error';
import { DigitalTwinService } from '../../digital-twin/application/digital-twin.service';
import { VoiceCloneService } from '../../voice-identity/application/voice-clone.service';
import { ConsentService } from '../application/consent.service';
import { RevocationService } from '../application/revocation.service';
import { ConsentNotFoundError } from '../domain/errors';
import { mapGovernanceError } from './error-mapping';

/**
 * Portal-facing governance routes. `POST /consents/{id}/revoke` is not
 * individually named in `api-contracts.md` (only the SUPER_ADMIN control
 * path is), but is required by `workflows-state-machines.md` §3's own actor
 * list for twin revocation — "identity owner, SUPER_ADMIN" — and by
 * `prd.md` §3.1: the identity owner "holds consent, revocation and deletion
 * rights" directly, not only through an administrator (P5.02 AC-3).
 *
 * `GET /digital-twin/status` is `api-contracts.md` §3.5, composing
 * `digital-twin` and `voice-identity` — the reason `governance` depends on
 * both (module.manifest.json).
 */
@Controller(`${API_BASE_PATH}`)
export class PortalGovernanceController {
  constructor(
    @Inject(ConsentService) private readonly consents: ConsentService,
    @Inject(RevocationService) private readonly revocation: RevocationService,
    @Inject(DigitalTwinService) private readonly digitalTwin: DigitalTwinService,
    @Inject(VoiceCloneService) private readonly voiceClone: VoiceCloneService,
  ) {}

  /**
   * ADR-0036 — `GET /consents/{id}` (P15.11 dependency closure). Not a new
   * resource: `ConsentService.getStatus` already existed (P5.01 AC-3), built
   * for exactly this read and never wired to a route. `evidenceRef` is
   * deliberately absent from `consentStatusSchema` (already true before
   * this session) — never exposed beyond what P5.01 itself authorized.
   */
  @Get('consents/:id')
  @Guard(
    authenticatedRoute(undefined, {
      note: 'ADR-0036 — identity-owner-only, checked in the service, same as revokeOwn below.',
    }),
  )
  async getOwn(@CurrentActor() actor: CurrentActorType, @Param('id') consentId: string) {
    if (!actor.tenantId) throw AppError.forbidden();
    try {
      await this.consents.assertIsIdentityOwner(actor.tenantId, actor.userId);
      const status = await this.consents.getStatus(actor.tenantId, consentId);
      if (!status) throw new ConsentNotFoundError();
      return consentStatusSchema.parse({
        id: status.consent.id,
        identityOwnerId: status.consent.identityOwnerId,
        consentVersion: status.consent.consentVersion,
        scope: status.consent.scope,
        prohibitedUses: status.consent.prohibitedUses,
        validFrom: status.consent.validFrom.toISOString(),
        validUntil: status.consent.validUntil?.toISOString() ?? null,
        active: status.active,
        revokedAt: status.consent.revokedAt?.toISOString() ?? null,
        propagationState: status.consent.propagationState,
      });
    } catch (error) {
      mapGovernanceError(error);
    }
  }

  @Post('consents/:id/revoke')
  @HttpCode(200)
  @Guard(
    authenticatedRoute(undefined, {
      note: 'P5.02 AC-3 — identity-owner-only, checked in the service (not by role list; identity_owner is not computed session-wide, see session.service.ts).',
    }),
  )
  async revokeOwn(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') consentId: string,
    @ContractBody(revokeConsentRequestSchema) body: RevokeConsentRequest,
  ) {
    if (!actor.tenantId) throw AppError.forbidden();
    try {
      await this.consents.assertIsIdentityOwner(actor.tenantId, actor.userId);
      const result = await this.revocation.revoke(
        actor.tenantId,
        { userId: actor.userId, type: actor.type },
        consentId,
        body.reason,
        currentCorrelationId() ?? null,
      );
      return {
        consentId: result.consent.id,
        revokedAt: result.consent.revokedAt?.toISOString() ?? null,
        propagationState: result.propagationState,
      };
    } catch (error) {
      mapGovernanceError(error);
    }
  }

  @Get('digital-twin/status')
  @Guard(authenticatedRoute(['portal_user']))
  async status(@CurrentActor() actor: CurrentActorType) {
    if (!actor.tenantId) throw AppError.forbidden();
    const [twin, voice] = await Promise.all([
      this.digitalTwin.getStatus(actor.tenantId),
      this.voiceClone.getStatus(actor.tenantId),
    ]);
    return { twin, voice };
  }
}
