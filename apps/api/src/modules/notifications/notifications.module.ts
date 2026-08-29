import { DynamicModule, Module } from '@nestjs/common';
import type { VyraDatabase } from '@vyra/database';
import { DATABASE } from '../../common/database/database.tokens';
import { NotificationsService } from './application/notifications.service';
import { NotificationsController } from './infrastructure/notifications.controller';

export interface NotificationsModuleOptions {
  database: VyraDatabase;
}

/**
 * `notifications` — module 20 of `architecture.md` §4 (P16.06, ADR-0027).
 * Read-only: every `notification` row is written by `createNotification`
 * (`@vyra/database`), called from the module that owns each FR-NT01
 * trigger — never from here.
 */
@Module({})
export class NotificationsModule {
  static register(options: NotificationsModuleOptions): DynamicModule {
    return {
      module: NotificationsModule,
      controllers: [NotificationsController],
      providers: [{ provide: DATABASE, useValue: options.database }, NotificationsService],
      exports: [NotificationsService],
    };
  }
}
