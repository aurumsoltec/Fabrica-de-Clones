import { Controller, Get, Inject } from '@nestjs/common';
import {
  API_BASE_PATH,
  calendarQuerySchema,
  studioCalendarQuerySchema,
  type CalendarResponse,
  type StudioCalendarQuery,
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
   * `GET /studio/calendar?tenantId=&from=&to=` — ADR-0036 (P15.16). The same
   * `CalendarService.listInRange` as the Portal route above; `tenantId` is
   * the explicit target an already-role-gated Studio operator names,
   * `api-contracts.md` §4's convention (never the operator's own session
   * tenant — an internal actor has none).
   */
  @Get('studio/calendar')
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'ADR-0036 — thin Studio read over P13 calendar.' }))
  async studioList(@ContractQuery(studioCalendarQuerySchema) query: StudioCalendarQuery): Promise<CalendarResponse> {
    const from = new Date(query.from);
    const to = new Date(query.to);
    if (to <= from) throw AppError.validationFailed([{ pointer: '/to', reason: 'range_not_increasing' }]);

    const data = await this.calendar.listInRange(query.tenantId, from, to);
    return { data };
  }
}
