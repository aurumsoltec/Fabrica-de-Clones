import { Controller, Get, Inject } from '@nestjs/common';
import {
  API_BASE_PATH,
  socialConnectionListResponseSchema,
  studioSocialConnectionsQuerySchema,
  type SocialConnectionListResponse,
  type StudioSocialConnectionsQuery,
} from '@vyra/contracts';
import { authenticatedRoute } from '@vyra/security';
import { ContractQuery } from '../../../common/pipes/contract';
import { Guard } from '../../../common/guards/route-guard.decorator';
import { SocialConnectionsService } from '../application/social-connections.service';

/**
 * `GET /studio/social-connections?tenantId=` — ADR-0037 (P22.07). Kept in
 * its own file (one `@Controller` class per file, matching every other
 * controller in this codebase) — the class-6 authorization-matrix's static
 * analyzer (`scripts/fitness/lib/route-manifest.mjs`) resolves a route's
 * base path from the first `@Controller` it finds *per file*, so a second
 * controller class sharing `social-connections.controller.ts` would have
 * silently mis-scoped this route under `/social-connections` instead of
 * `/studio/social-connections`.
 *
 * Calls the exact same `SocialConnectionsService.list` the Portal's own
 * `GET /social-connections` already returns — never a token value (FF-10).
 */
@Controller(`${API_BASE_PATH}/studio/social-connections`)
export class StudioSocialConnectionsController {
  constructor(@Inject(SocialConnectionsService) private readonly service: SocialConnectionsService) {}

  @Get()
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER', 'PUBLISHER'], { note: 'ADR-0037 — connection health, explicit tenantId.' }))
  async list(@ContractQuery(studioSocialConnectionsQuerySchema) query: StudioSocialConnectionsQuery): Promise<SocialConnectionListResponse> {
    const data = await this.service.list(query.tenantId);
    return socialConnectionListResponseSchema.parse({ data });
  }
}
