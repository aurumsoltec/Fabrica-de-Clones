import { DynamicModule, Module } from '@nestjs/common';
import type { VyraDatabase } from '@vyra/database';
import type { StorageProvider } from '@vyra/providers';
import { DATABASE } from '../../common/database/database.tokens';
import { KnowledgeService } from './application/knowledge.service';
import { KnowledgeController } from './infrastructure/knowledge.controller';
import { KNOWLEDGE_UPLOAD_TTL_SECONDS } from './infrastructure/knowledge.tokens';
import { STORAGE_PROVIDER } from './infrastructure/storage-provider.token';

export interface KnowledgeModuleOptions {
  database: VyraDatabase;
  storageProvider: StorageProvider;
  uploadTtlSeconds: number;
}

/**
 * `knowledge` — module 9 of `architecture.md` §4. The HTTP surface
 * `api-contracts.md` §3.6/§4 fixes over the already-built repository layer
 * (`packages/database/src/knowledge/*`, P9.01-P9.09).
 */
@Module({})
export class KnowledgeModule {
  static register(options: KnowledgeModuleOptions): DynamicModule {
    return {
      module: KnowledgeModule,
      controllers: [KnowledgeController],
      providers: [
        { provide: DATABASE, useValue: options.database },
        { provide: STORAGE_PROVIDER, useValue: options.storageProvider },
        { provide: KNOWLEDGE_UPLOAD_TTL_SECONDS, useValue: options.uploadTtlSeconds },
        KnowledgeService,
      ],
      exports: [],
    };
  }
}
