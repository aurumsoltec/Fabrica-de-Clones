import { DynamicModule, Module } from '@nestjs/common';
import type { VyraDatabase } from '@vyra/database';
import { DATABASE } from '../../common/database/database.tokens';
import { ContentService } from './application/content.service';
import { CONTENT_UNIT_OF_WORK } from './domain/ports';
import { ContentController } from './infrastructure/content.controller';
import { PgContentUnitOfWork } from './infrastructure/content-unit-of-work';

export interface ContentModuleOptions {
  database: VyraDatabase;
}

/**
 * `content` — module 8 of `architecture.md` §4: "Requests, briefings,
 * scripts, items." Module invariant: `content_item` state changes only via
 * the state machine (I-CT1) — this module never writes it; see
 * `content.service.ts`'s doc comment.
 */
@Module({})
export class ContentModule {
  static register(options: ContentModuleOptions): DynamicModule {
    return {
      module: ContentModule,
      controllers: [ContentController],
      providers: [
        { provide: DATABASE, useValue: options.database },
        { provide: CONTENT_UNIT_OF_WORK, useClass: PgContentUnitOfWork },
        ContentService,
      ],
      exports: [ContentService],
    };
  }
}
