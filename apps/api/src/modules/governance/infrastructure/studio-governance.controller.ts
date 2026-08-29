import { Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
import {
  API_BASE_PATH,
  createIdentityOwnerRequestSchema,
  grantConsentRequestSchema,
  studioConsentsResponseSchema,
  studioListConsentsQuerySchema,
  type CreateIdentityOwnerRequest,
  type GrantConsentRequest,
  type StudioListConsentsQuery,
} from '@vyra/contracts';
import { currentCorrelationId } from '@vyra/observability';
import { authenticatedRoute } from '@vyra/security';
import { ContractBody, ContractQuery } from '../../../common/pipes/contract';
import { Guard } from '../../../common/guards/route-guard.decorator';
import { CurrentActor, type CurrentActor as CurrentActorType } from '../../../common/auth/current-actor.decorator';
import { ConsentService } from '../application/consent.service';
import { mapGovernanceError } from './error-mapping';

/**
 * `POST /studio/identity-owners`, `POST /studio/consents` — `api-contracts.md`
 * §4: internal routes accept an explicit `tenantId`, require an internal
 * role, and write an audit record on every mutation (P5.01, P5.02, P5.09).
 * Not individually named in `api-contracts.md` (only the Studio twin/voice
 * screens P15.13 are), but necessary: `POST /studio/digital-twins/{id}/
 * provision` and `POST /studio/voice-clones/{id}/verify-start` both require
 * an active `consent_id` to already exist.
 */
@Controller(`${API_BASE_PATH}/studio`)
export class StudioGovernanceController {
  constructor(@Inject(ConsentService) private readonly consents: ConsentService) {}

  /**
   * `GET /studio/consents?tenantId=` — ADR-0037 (P22.09 AC-2). Every consent
   * recorded for the tenant, each carrying the same `active`/derivation
   * `P5.01 AC-3`'s own `GET /consents/{id}` already computes — never a
   * fabricated status.
   */
  @Get('consents')
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN'], { note: 'ADR-0037 — tenant-wide consent read.' }))
  async listForTenant(@ContractQuery(studioListConsentsQuerySchema) query: StudioListConsentsQuery) {
    const rows = await this.consents.listForTenant(query.tenantId);
    return studioConsentsResponseSchema.parse({
      data: rows.map(({ consent, active }) => ({
        id: consent.id,
        identityOwnerId: consent.identityOwnerId,
        consentVersion: consent.consentVersion,
        scope: consent.scope,
        prohibitedUses: consent.prohibitedUses,
        validFrom: consent.validFrom.toISOString(),
        validUntil: consent.validUntil?.toISOString() ?? null,
        active,
        revokedAt: consent.revokedAt?.toISOString() ?? null,
        propagationState: consent.propagationState,
      })),
    });
  }

  @Post('identity-owners')
  @HttpCode(201)
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'P5.02 AC-1 — the identity_owner entity.' }))
  async createIdentityOwner(
    @CurrentActor() actor: CurrentActorType,
    @ContractBody(createIdentityOwnerRequestSchema) body: CreateIdentityOwnerRequest,
  ) {
    try {
      const owner = await this.consents.createIdentityOwner(
        body.tenantId,
        { userId: actor.userId, type: actor.type },
        { fullName: body.fullName, contactRef: body.contactRef ?? null },
        currentCorrelationId() ?? null,
      );
      return owner;
    } catch (error) {
      mapGovernanceError(error);
    }
  }

  @Post('consents')
  @HttpCode(201)
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'P5.01 AC-1/AC-2 — grant creates a new version.' }))
  async grant(
    @CurrentActor() actor: CurrentActorType,
    @ContractBody(grantConsentRequestSchema) body: GrantConsentRequest,
  ) {
    try {
      const consent = await this.consents.grant(
        body.tenantId,
        { userId: actor.userId, type: actor.type },
        {
          identityOwnerId: body.identityOwnerId,
          scope: body.scope,
          prohibitedUses: body.prohibitedUses?.prohibitedUses ?? [],
          evidenceRef: body.evidenceRef,
          validFrom: body.validFrom ? new Date(body.validFrom) : new Date(),
          validUntil: body.validUntil ? new Date(body.validUntil) : null,
          grantedBy: actor.userId,
        },
        currentCorrelationId() ?? null,
      );
      return {
        id: consent.id,
        identityOwnerId: consent.identityOwnerId,
        consentVersion: consent.consentVersion,
        scope: consent.scope,
        prohibitedUses: consent.prohibitedUses,
        validFrom: consent.validFrom.toISOString(),
        validUntil: consent.validUntil?.toISOString() ?? null,
      };
    } catch (error) {
      mapGovernanceError(error);
    }
  }
}
