import { DynamicModule, Module } from '@nestjs/common';
import type { VyraDatabase } from '@vyra/database';
import { DATABASE } from '../../common/database/database.tokens';
import { SocialConnectionsService } from './application/social-connections.service';
import { SOCIAL_CONNECTIONS_CONFIG, SOCIAL_OAUTH_TRANSPORT, type SocialConnectionsConfig, type SocialOAuthTransport } from './domain/ports';
import { SocialConnectionsController } from './infrastructure/social-connections.controller';
import { StudioSocialConnectionsController } from './infrastructure/studio-social-connections.controller';

export interface SocialConnectionsModuleOptions {
  database: VyraDatabase;
  transport: SocialOAuthTransport;
  config: SocialConnectionsConfig;
}

/**
 * `social-connections` — module 14 of `architecture.md` §4: the OAuth
 * acquisition flow (P13.02). No module dependency — it writes
 * `social_connection` directly, already tenant-RLS'd, and never touches
 * `content_item.state` (FF-06's target stays `workflow`'s alone).
 */
@Module({})
export class SocialConnectionsModule {
  static register(options: SocialConnectionsModuleOptions): DynamicModule {
    return {
      module: SocialConnectionsModule,
      controllers: [SocialConnectionsController, StudioSocialConnectionsController],
      providers: [
        { provide: DATABASE, useValue: options.database },
        { provide: SOCIAL_OAUTH_TRANSPORT, useValue: options.transport },
        { provide: SOCIAL_CONNECTIONS_CONFIG, useValue: options.config },
        SocialConnectionsService,
      ],
      exports: [SocialConnectionsService],
    };
  }
}
