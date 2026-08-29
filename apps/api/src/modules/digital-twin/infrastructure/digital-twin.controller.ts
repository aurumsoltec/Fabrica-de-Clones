import { Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import {
  API_BASE_PATH,
  provisionDigitalTwinRequestSchema,
  studioDigitalTwinsResponseSchema,
  studioTenantScopeQuerySchema,
  type ProvisionDigitalTwinRequest,
  type StudioTenantScopeQuery,
} from '@vyra/contracts';
import { currentCorrelationId } from '@vyra/observability';
import { authenticatedRoute } from '@vyra/security';
import { ContractBody, ContractQuery } from '../../../common/pipes/contract';
import { Guard } from '../../../common/guards/route-guard.decorator';
import { CurrentActor, type CurrentActor as CurrentActorType } from '../../../common/auth/current-actor.decorator';
import { DigitalTwinService } from '../application/digital-twin.service';
import { mapTwinError } from './error-mapping';

/**
 * `POST /studio/digital-twins/{id}/provision` — `api-contracts.md` §4.
 * Internal routes accept an explicit `tenantId` and require an internal
 * role and write an audit record on every mutation (P5.04, P5.09).
 */
@Controller(`${API_BASE_PATH}/studio/digital-twins`)
export class DigitalTwinController {
  constructor(@Inject(DigitalTwinService) private readonly twins: DigitalTwinService) {}

  /** `GET /studio/digital-twins?tenantId=` — ADR-0037 (P22.09). */
  @Get()
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'ADR-0037 — identity-asset list, explicit tenantId.' }))
  async list(@ContractQuery(studioTenantScopeQuerySchema) query: StudioTenantScopeQuery) {
    const twins = await this.twins.list(query.tenantId);
    const data = await Promise.all(
      twins.map(async (t) => ({
        id: t.id,
        status: t.status,
        engine: t.engine ?? 'unresolved',
        consentId: t.consentId,
        createdAt: t.createdAt.toISOString(),
        capabilities: await this.twins.getCapabilities(query.tenantId, t.capabilitySnapshotId),
        revocationPropagationState: t.revocationPropagationState,
      })),
    );
    return studioDigitalTwinsResponseSchema.parse({ data });
  }

  @Post(':id/provision')
  @HttpCode(200)
  @Guard(
    authenticatedRoute(['OPERATIONS_MANAGER'], {
      note: 'workflows-state-machines.md §3 — draft -> provisioning -> active, folded for the mock provider.',
    }),
  )
  async provision(
    @CurrentActor() actor: CurrentActorType,
    @Param('id') twinId: string,
    @ContractBody(provisionDigitalTwinRequestSchema) body: ProvisionDigitalTwinRequest,
  ) {
    try {
      const twin = await this.twins.provision(
        body.tenantId,
        { userId: actor.userId, type: actor.type },
        { twinId, consentId: body.consentId, displayName: body.displayName },
        currentCorrelationId() ?? null,
      );
      return {
        id: twin.id,
        status: twin.status,
        engine: twin.engine,
        capabilitySnapshotId: twin.capabilitySnapshotId,
      };
    } catch (error) {
      mapTwinError(error);
    }
  }
}
