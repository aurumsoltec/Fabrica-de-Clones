import { Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import {
  API_BASE_PATH,
  createVoiceCloneRequestSchema,
  studioTenantScopeQuerySchema,
  studioVoiceClonesResponseSchema,
  type CreateVoiceCloneRequest,
  type StudioTenantScopeQuery,
} from '@vyra/contracts';
import { currentCorrelationId } from '@vyra/observability';
import { authenticatedRoute } from '@vyra/security';
import { ContractBody, ContractQuery } from '../../../common/pipes/contract';
import { Guard } from '../../../common/guards/route-guard.decorator';
import { CurrentActor, type CurrentActor as CurrentActorType } from '../../../common/auth/current-actor.decorator';
import { VoiceCloneService } from '../application/voice-clone.service';
import { mapVoiceCloneError } from './error-mapping';

/**
 * `POST /studio/voice-clones/{id}/verify-start` — `api-contracts.md` §4.
 * Creates the provider-side clone on first call and re-syncs its lifecycle
 * state on every later call (P5.05, P5.08).
 */
@Controller(`${API_BASE_PATH}/studio/voice-clones`)
export class VoiceCloneController {
  constructor(@Inject(VoiceCloneService) private readonly clones: VoiceCloneService) {}

  /** `GET /studio/voice-clones?tenantId=` — ADR-0037 (P22.09). */
  @Get()
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'ADR-0037 — identity-asset list, explicit tenantId.' }))
  async list(@ContractQuery(studioTenantScopeQuerySchema) query: StudioTenantScopeQuery) {
    const clones = await this.clones.list(query.tenantId);
    return studioVoiceClonesResponseSchema.parse({
      data: clones.map((c) => ({
        id: c.id,
        kind: c.kind,
        status: c.status,
        verificationState: c.verificationState,
        consentId: c.consentId,
        createdAt: c.createdAt.toISOString(),
      })),
    });
  }

  @Post(':id/verify-start')
  @HttpCode(200)
  @Guard(
    authenticatedRoute(['OPERATIONS_MANAGER'], {
      note: 'workflows-state-machines.md §4 — FR-VC01, the identity owner completes provider verification personally; VYRA only syncs the resulting state.',
    }),
  )
  async verifyStart(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') cloneId: string,
    @ContractBody(createVoiceCloneRequestSchema) body: CreateVoiceCloneRequest,
  ) {
    try {
      const clone = await this.clones.verifyStart(
        body.tenantId,
        { userId: actor.userId, type: actor.type },
        {
          cloneId,
          consentId: body.consentId,
          kind: body.kind,
          displayName: body.displayName,
          sampleAssetRefs: body.sampleAssetRefs,
        },
        currentCorrelationId() ?? null,
      );
      return {
        id: clone.id,
        kind: clone.kind,
        status: clone.status,
        verificationState: clone.verificationState,
      };
    } catch (error) {
      mapVoiceCloneError(error);
    }
  }
}
