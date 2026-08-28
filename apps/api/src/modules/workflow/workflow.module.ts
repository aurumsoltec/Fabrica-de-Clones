import { DynamicModule, Module } from '@nestjs/common';
import type { VyraDatabase } from '@vyra/database';
import type { StorageProvider, VideoProvider } from '@vyra/providers';
import { DATABASE } from '../../common/database/database.tokens';
import { WorkflowCatalog, type WorkflowCatalogOptions } from './application/catalog';
import { WorkflowEngine } from './application/engine';
import { WorkflowGuards } from './application/guards';
import { WORKFLOW_CATALOG_OPTIONS, WORKFLOW_UNIT_OF_WORK } from './domain/ports';
import { SIGNED_URL_TTL_SECONDS, STORAGE_PROVIDER, WorkflowController } from './infrastructure/workflow.controller';
import { PgWorkflowUnitOfWork } from './infrastructure/workflow-unit-of-work';
import { SQS_CLIENT, VIDEO_PROVIDER, StudioOpsController, type SqsClient } from './infrastructure/studio-ops.controller';

export interface WorkflowModuleOptions {
  database: VyraDatabase;
  /** P11.07 — signed URL issuance for `media_asset` access. */
  storageProvider: StorageProvider;
  signedUrlTtlSeconds: number;
  /**
   * The already-built `GovernanceModule.register(...)` instance — not fresh
   * options. `governance` re-registering `digital-twin`/`voice-identity`
   * itself (its own `allowedDependencies`) means `workflow` must reuse that
   * exact module object rather than building a second one: NestJS treats two
   * separate `.register()` calls, even with identical options, as two
   * distinct module instances, which would bind `governance`'s controllers
   * twice. `AppModule` constructs `governanceModule` once and passes it here
   * *and* into its own top-level `imports`.
   */
  governanceModule: DynamicModule;
  catalog: WorkflowCatalogOptions;
  /** ADR-0036 — `GET /studio/queues`'s in-flight/DLQ-depth metrics; `queue.createSqsClient()`'s own env-driven resolution decides real SQS vs. LocalStack. */
  sqsClient: SqsClient;
  /** ADR-0036 — `POST /studio/generation-attempts/{id}/reconcile`'s poll-only reconciler (GATE-HG02: mock only). */
  videoProvider: VideoProvider;
}

/**
 * `workflow` — module 10 of `architecture.md` §4: "Transition engine,
 * guards, effects." Module invariant: every transition is idempotent
 * (P8.03). `content_item.state` is written only here (I-CT1, FF-06,
 * P8.11); nothing outside `infrastructure/content-item-repository.ts`
 * issues that write.
 */
@Module({})
export class WorkflowModule {
  static register(options: WorkflowModuleOptions): DynamicModule {
    return {
      module: WorkflowModule,
      imports: [options.governanceModule],
      controllers: [WorkflowController, StudioOpsController],
      providers: [
        { provide: DATABASE, useValue: options.database },
        { provide: WORKFLOW_UNIT_OF_WORK, useClass: PgWorkflowUnitOfWork },
        { provide: WORKFLOW_CATALOG_OPTIONS, useValue: options.catalog },
        { provide: STORAGE_PROVIDER, useValue: options.storageProvider },
        { provide: SIGNED_URL_TTL_SECONDS, useValue: options.signedUrlTtlSeconds },
        { provide: SQS_CLIENT, useValue: options.sqsClient },
        { provide: VIDEO_PROVIDER, useValue: options.videoProvider },
        WorkflowGuards,
        WorkflowCatalog,
        WorkflowEngine,
      ],
      exports: [WorkflowEngine, WorkflowCatalog],
    };
  }
}
