import { DynamicModule, Module } from '@nestjs/common';
import type { VyraDatabase } from '@vyra/database';
import { DATABASE } from '../../common/database/database.tokens';
import { CalendarService } from './application/calendar.service';
import { CalendarController } from './infrastructure/calendar.controller';

export interface CalendarModuleOptions {
  database: VyraDatabase;
}

/**
 * `calendar` — module 13 of `architecture.md` §4: the editorial calendar
 * read model (P13.01). No module dependency: it reads `scheduled_publication`
 * and `social_connection` directly, both already tenant-RLS'd.
 */
@Module({})
export class CalendarModule {
  static register(options: CalendarModuleOptions): DynamicModule {
    return {
      module: CalendarModule,
      controllers: [CalendarController],
      providers: [{ provide: DATABASE, useValue: options.database }, CalendarService],
      exports: [CalendarService],
    };
  }
}
