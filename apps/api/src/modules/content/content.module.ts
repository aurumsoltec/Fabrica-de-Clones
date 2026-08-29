import { DynamicModule, Module } from '@nestjs/common';
import type { VyraDatabase } from '@vyra/database';
import { DATABASE } from '../../common/database/database.tokens';
import { ContentService } from './application/content.service';
import { CONTENT_UNIT_OF_WORK } from './domain/ports';
import { ContentController, MAX_SCRIPT_REVISIONS, SCRIPT_WORDS_PER_MINUTE } from './infrastructure/content.controller';
import { PgContentUnitOfWork } from './infrastructure/content-unit-of-work';

export interface ContentModuleOptions {
  database: VyraDatabase;
  /** OQ-PX-02/ASM-P22-02 — `config.SCRIPT_WORDS_PER_MINUTE`, never a literal (P22.02 AC-3). */
  scriptWordsPerMinute: number;
  /** T07/`config.MAX_SCRIPT_REVISIONS` — surfaced read-only to the version rail (P22.03 AC-4); the workflow module owns enforcing it. */
  maxScriptRevisions: number;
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
        { provide: SCRIPT_WORDS_PER_MINUTE, useValue: options.scriptWordsPerMinute },
        { provide: MAX_SCRIPT_REVISIONS, useValue: options.maxScriptRevisions },
        ContentService,
      ],
      exports: [ContentService],
    };
  }
}
