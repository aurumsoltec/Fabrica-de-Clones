import { Controller, Get, Inject } from '@nestjs/common';
import {
  API_BASE_PATH,
  studioIdentityVersionsResponseSchema,
  studioTenantScopeQuerySchema,
  type StudioIdentityVersionsResponse,
  type StudioTenantScopeQuery,
} from '@vyra/contracts';
import { authenticatedRoute } from '@vyra/security';
import { ContractQuery } from '../../../common/pipes/contract';
import { Guard } from '../../../common/guards/route-guard.decorator';
import { DigitalIdentityService } from '../application/digital-identity.service';

/**
 * `GET /studio/identity-versions?tenantId=` — ADR-0037 (P22.09 AC-4). Kept
 * in its own file (one `@Controller` per file — the class-6 authorization-
 * matrix analyzer resolves a route's base path from the first `@Controller`
 * it finds per file). `digital-identity`'s own module comment noted this
 * module had "no HTTP surface yet... will gain a controller when a later
 * epic needs one" — this is that epic.
 */
@Controller(`${API_BASE_PATH}/studio/identity-versions`)
export class StudioIdentityVersionsController {
  constructor(@Inject(DigitalIdentityService) private readonly identity: DigitalIdentityService) {}

  @Get()
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'ADR-0037 — identity version timeline, explicit tenantId.' }))
  async list(@ContractQuery(studioTenantScopeQuerySchema) query: StudioTenantScopeQuery): Promise<StudioIdentityVersionsResponse> {
    const versions = await this.identity.getVersionHistory(query.tenantId);
    return studioIdentityVersionsResponseSchema.parse({
      data: versions.map((v) => ({
        id: v.id,
        element: v.element,
        versionNumber: v.versionNumber,
        activeFrom: v.activeFrom.toISOString(),
        activeTo: v.activeTo?.toISOString() ?? null,
      })),
    });
  }
}
