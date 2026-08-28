import { DynamicModule, Module } from '@nestjs/common';
import type { VyraDatabase } from '@vyra/database';
import { DATABASE } from '../../common/database/database.tokens';
import { WorkflowCatalog, type WorkflowCatalogOptions } from './application/catalog';
import { WorkflowEngine } from './application/engine';
import { WorkflowGuards } from './application/guards';
import { WORKFLOW_CATALOG_OPTIONS, WORKFLOW_UNIT_OF_WORK } from './domain/ports';
import { WorkflowController } from './infrastructure/workflow.controller';
import { PgWorkflowUnitOfWork } from './infrastructure/workflow-unit-of-work';

export interface WorkflowModuleOptions {
  database: VyraDatabase;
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
      controllers: [WorkflowController],
      providers: [
        { provide: DATABASE, useValue: options.database },
        { provide: WORKFLOW_UNIT_OF_WORK, useClass: PgWorkflowUnitOfWork },
        { provide: WORKFLOW_CATALOG_OPTIONS, useValue: options.catalog },
        WorkflowGuards,
        WorkflowCatalog,
        WorkflowEngine,
      ],
      exports: [WorkflowEngine, WorkflowCatalog],
    };
  }
}
