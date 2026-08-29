import { Controller, Delete, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import {
  API_BASE_PATH,
  oauthCallbackQuerySchema,
  socialConnectionListResponseSchema,
  socialConnectionViewSchema,
  socialPlatformSchema,
  startOAuthResponseSchema,
  studioSocialConnectionsQuerySchema,
  type OAuthCallbackQuery,
  type SocialConnectionListResponse,
  type SocialConnectionView,
  type SocialPlatform,
  type StartOAuthResponse,
  type StudioSocialConnectionsQuery,
} from '@vyra/contracts';
import { authenticatedRoute } from '@vyra/security';
import { ContractParam, ContractQuery } from '../../../common/pipes/contract';
import { Guard } from '../../../common/guards/route-guard.decorator';
import { CurrentActor, type CurrentActor as CurrentActorType } from '../../../common/auth/current-actor.decorator';
import { SocialConnectionsService } from '../application/social-connections.service';
import { mapSocialConnectionsError } from './error-mapping';

/** `api-contracts.md` §3.7 — the four social-connection routes (P13.02). */
@Controller(`${API_BASE_PATH}/social-connections`)
export class SocialConnectionsController {
  constructor(@Inject(SocialConnectionsService) private readonly service: SocialConnectionsService) {}

  @Get()
  @Guard(authenticatedRoute(['portal_user']))
  async list(@CurrentActor() actor: CurrentActorType): Promise<SocialConnectionListResponse> {
    const data = await this.service.list(actor.tenantId!);
    return socialConnectionListResponseSchema.parse({ data });
  }

  @Post(':platform/start')
  @HttpCode(200)
  @Guard(authenticatedRoute(['portal_user']))
  start(
    @CurrentActor() actor: CurrentActorType,
    @ContractParam('platform', socialPlatformSchema) platform: SocialPlatform,
  ): StartOAuthResponse {
    const response = this.service.startOAuth(actor.sessionId, platform);
    return startOAuthResponseSchema.parse(response);
  }

  @Get('callback')
  @Guard(authenticatedRoute(['portal_user']))
  async callback(
    @CurrentActor() actor: CurrentActorType,
    @ContractQuery(oauthCallbackQuerySchema) query: OAuthCallbackQuery,
  ): Promise<SocialConnectionView> {
    try {
      const row = await this.service.completeOAuth(actor.tenantId!, actor.sessionId, query);
      return socialConnectionViewSchema.parse(row);
    } catch (error) {
      mapSocialConnectionsError(error);
    }
  }

  @Delete(':id')
  @HttpCode(204)
  @Guard(authenticatedRoute(['portal_user']))
  async disconnect(@CurrentActor() actor: CurrentActorType, @Param('id') id: string): Promise<void> {
    try {
      await this.service.disconnect(actor.tenantId!, id);
    } catch (error) {
      mapSocialConnectionsError(error);
    }
  }
}

/**
 * `GET /studio/social-connections?tenantId=` — ADR-0037 (P22.07). A
 * separate controller (a distinct route prefix, not a method under
 * `SocialConnectionsController` above) calling the exact same
 * `SocialConnectionsService.list` — the same projection `GET /
 * social-connections` already returns; never a token value (FF-10).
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
