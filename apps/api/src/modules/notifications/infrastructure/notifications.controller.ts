import { Controller, Get, Inject } from '@nestjs/common';
import {
  API_BASE_PATH,
  cursorPaginationQuerySchema,
  notificationListResponseSchema,
  type NotificationListResponse,
} from '@vyra/contracts';
import { authenticatedRoute } from '@vyra/security';
import { ContractQuery } from '../../../common/pipes/contract';
import { Guard } from '../../../common/guards/route-guard.decorator';
import { CurrentActor, type CurrentActor as CurrentActorType } from '../../../common/auth/current-actor.decorator';
import { NotificationsService, type NotificationView } from '../application/notifications.service';

/**
 * `api-contracts.md` §3.9 — OQ-P16-02's additive `v1` read route. Tenant
 * derived server-side from the session (§1's own rule); `recipientRef` is
 * the caller's own `userId`, never accepted from the client, so one portal
 * user can never read another recipient's notifications even within the
 * same tenant (zero cross-tenant/cross-recipient leakage, AC of P16.06).
 */
@Controller(`${API_BASE_PATH}`)
export class NotificationsController {
  constructor(@Inject(NotificationsService) private readonly notifications: NotificationsService) {}

  @Get('notifications')
  @Guard(authenticatedRoute(['portal_user']))
  async list(
    @CurrentActor() actor: CurrentActorType,
    @ContractQuery(cursorPaginationQuerySchema) query: { cursor?: string; limit: number },
  ): Promise<NotificationListResponse> {
    const page = await this.notifications.list(actor.tenantId!, actor.userId, {
      cursor: query.cursor ?? null,
      limit: query.limit,
    });
    return notificationListResponseSchema.parse({
      data: page.items.map(toApiView),
      nextCursor: page.nextCursor,
    });
  }
}

function toApiView(v: NotificationView) {
  return {
    id: v.id,
    kind: v.kind,
    payload: v.payload,
    status: v.status,
    sentAt: v.sentAt,
    createdAt: v.createdAt,
  };
}
