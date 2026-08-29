import { Controller, Get, Inject } from '@nestjs/common';
import {
  API_BASE_PATH,
  performanceQuerySchema,
  studioPerformanceQuerySchema,
  type PerformanceQuery,
  type PerformanceResponse,
  type StudioPerformanceQuery,
  type StudioPerformanceResponse,
} from '@vyra/contracts';
import { authenticatedRoute } from '@vyra/security';
import { ContractQuery } from '../../../common/pipes/contract';
import { Guard } from '../../../common/guards/route-guard.decorator';
import { CurrentActor, type CurrentActor as CurrentActorType } from '../../../common/auth/current-actor.decorator';
import { PerformanceService } from '../application/performance.service';

/**
 * `GET /performance?contentItemId=&platform=&window=` — `api-contracts.md`
 * §3.5, P14.06. AC-4 — tenant is derived from the session (`@CurrentActor`);
 * the route accepts no `tenantId`. FF-16 (P14.07): this file, and every
 * file this module imports, must never reach `PublishingProvider` —
 * `PerformanceService` reads `performance_snapshot` only.
 */
@Controller(`${API_BASE_PATH}`)
export class PerformanceController {
  constructor(@Inject(PerformanceService) private readonly performance: PerformanceService) {}

  @Get('performance')
  @Guard(authenticatedRoute(['portal_user']))
  async list(
    @CurrentActor() actor: CurrentActorType,
    @ContractQuery(performanceQuerySchema) query: PerformanceQuery,
  ): Promise<PerformanceResponse> {
    const data = await this.performance.list(actor.tenantId!, query);
    return { data };
  }

  /**
   * `GET /studio/performance?tenantId=&...` — ADR-0036 (P15.16). Same
   * `PerformanceService.list` (FF-16: snapshot-only, zero provider call) as
   * the Portal route above; `tenantId` is the explicit target an
   * already-role-gated Studio operator names.
   */
  @Get('studio/performance')
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'ADR-0036/0037 — thin Studio read over P14 performance, optionally cross-tenant.' }))
  async studioList(
    @ContractQuery(studioPerformanceQuerySchema) query: StudioPerformanceQuery,
  ): Promise<StudioPerformanceResponse> {
    const { tenantId, cursor, limit, ...filter } = query;
    if (tenantId) {
      const data = await this.performance.list(tenantId, filter);
      return { data: data.map((e) => ({ ...e, tenantId })), pageTenantIds: null, nextCursor: null };
    }
    const { entries, pageTenantIds, nextCursor } = await this.performance.listAcrossTenants(filter, { cursor, limit });
    return { data: entries, pageTenantIds, nextCursor };
  }
}
