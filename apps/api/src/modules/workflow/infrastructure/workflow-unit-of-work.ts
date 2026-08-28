import { Inject, Injectable } from '@nestjs/common';
import { withTenant, type TenantTransaction, type VyraDatabase } from '@vyra/database';
import { DATABASE } from '../../../common/database/database.tokens';
import type { WorkflowRepositories, WorkflowUnitOfWork } from '../domain/ports';
import { PgContentItemRepository } from './content-item-repository';
import { PgContentRequestWriteRepository } from './content-request-repository';
import { PgGenerationRepository } from './generation-repository';
import { PgPublicationRepository } from './publication-repository';
import { PgWorkflowAuditWriter } from './workflow-audit-writer';

@Injectable()
export class PgWorkflowUnitOfWork implements WorkflowUnitOfWork {
  constructor(@Inject(DATABASE) private readonly database: VyraDatabase) {}

  async run<T>(tenantId: string, fn: (repos: WorkflowRepositories) => Promise<T>): Promise<T> {
    return withTenant(this.database, { tenantId }, async (tx) => fn(buildRepositories(tx)));
  }

  /** Exposes the raw transaction for the engine, which needs `tx` itself for `withIdempotencyKey`/`writeDomainEvent`. */
  async runWithTx<T>(tenantId: string, fn: (tx: TenantTransaction, repos: WorkflowRepositories) => Promise<T>): Promise<T> {
    return withTenant(this.database, { tenantId }, async (tx) => fn(tx, buildRepositories(tx)));
  }
}

function buildRepositories(tx: TenantTransaction): WorkflowRepositories {
  return {
    contentRequests: new PgContentRequestWriteRepository(tx.client),
    items: new PgContentItemRepository(tx.client),
    generation: new PgGenerationRepository(tx.client),
    publication: new PgPublicationRepository(tx.client),
    audit: new PgWorkflowAuditWriter(tx.client),
  };
}
