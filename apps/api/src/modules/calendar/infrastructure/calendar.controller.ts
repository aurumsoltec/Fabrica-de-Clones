import { Controller, Get, Inject } from '@nestjs/common';
import {
  API_BASE_PATH,
  calendarQuerySchema,
  studioCalendarQuerySchema,
  type CalendarResponse,
  type StudioCalendarQuery,
  type StudioCalendarResponse,
} from '@vyra/contracts';
import { authenticatedRoute } from '@vyra/security';
import { ContractQuery } from '../../../common/pipes/contract';
import { Guard } from '../../../common/guards/route-guard.decorator';
import { CurrentActor, type CurrentActor as CurrentActorType } from '../../../common/auth/current-actor.decorator';
import { AppError } from '../../../common/errors/app-error';
import { CalendarService } from '../application/calendar.service';

/**
 * `GET /calendar?from=&to=` — `api-contracts.md` §3.3, P13.01 AC-2.
 * AC-4 — tenant is derived from the session (`@CurrentActor`); the route
 * accepts no `tenantId`.
 */
@Controller(`${API_BASE_PATH}`)
export class CalendarController {
  constructor(@Inject(CalendarService) private readonly calendar: CalendarService) {}

  @Get('calendar')
  @Guard(authenticatedRoute(['portal_user']))
  async list(
    @CurrentActor() actor: CurrentActorType,
    @ContractQuery(calendarQuerySchema) query: { from: string; to: string },
  ): Promise<CalendarResponse> {
    const from = new Date(query.from);
    const to = new Date(query.to);
    if (to <= from) throw AppError.validationFailed([{ pointer: '/to', reason: 'range_not_increasing' }]);

    const data = await this.calendar.listInRange(actor.tenantId!, from, to);
    return { data };
  }

  /**
   * `GET /studio/calendar?tenantId=&from=&to=` — ADR-0036 (P15.16), widened
   * by ADR-0037 (P22.07/P22.08): `tenantId` is now optional, folding
   * cross-tenant (§32.0's Distribution-is-cross-tenant-by-default) when
   * absent; `PUBLISHER` added alongside `OPERATIONS_MANAGER` — Distribution
   * is that role's own screen family, not just an operations one.
   */
  @Get('studio/calendar')
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER', 'PUBLISHER'], { note: 'ADR-0036/0037 — thin Studio read over P13 calendar, optionally cross-tenant.' }))
  async studioList(
    @ContractQuery(studioCalendarQuerySchema) query: StudioCalendarQuery,
  ): Promise<CalendarResponse | StudioCalendarResponse> {
    const from = new Date(query.from);
    const to = new Date(query.to);
    if (to <= from) throw AppError.validationFailed([{ pointer: '/to', reason: 'range_not_increasing' }]);

    if (query.tenantId) {
      const data = await this.calendar.listInRange(query.tenantId, from, to);
      return { data };
    }
    const data = await this.calendar.listAcrossTenants(from, to);
    return { data };
  }
}
