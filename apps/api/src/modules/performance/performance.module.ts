import { DynamicModule, Module } from '@nestjs/common';
import type { VyraDatabase } from '@vyra/database';
import { DATABASE } from '../../common/database/database.tokens';
import { PerformanceService } from './application/performance.service';
import { PerformanceController } from './infrastructure/performance.controller';

export interface PerformanceModuleOptions {
  database: VyraDatabase;
}

/**
 * `performance` — module 15 of `architecture.md` §4: the read-only
 * performance-snapshot API (P14.06). No module dependency: it reads
 * `performance_snapshot` (joined to `scheduled_publication` for
 * `contentItemId`), both already tenant-RLS'd. FF-16 (P14.07) forbids this
 * module from ever importing `PublishingProvider`.
 */
@Module({})
export class PerformanceModule {
  static register(options: PerformanceModuleOptions): DynamicModule {
    return {
      module: PerformanceModule,
      controllers: [PerformanceController],
      providers: [{ provide: DATABASE, useValue: options.database }, PerformanceService],
      exports: [PerformanceService],
    };
  }
}
