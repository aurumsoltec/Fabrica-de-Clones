import { Inject, Injectable } from '@nestjs/common';
import { getApprovalPolicy, withTenant, type VyraDatabase } from '@vyra/database';
import { DATABASE } from '../../../common/database/database.tokens';
import type { ContentRepositories, ContentUnitOfWork } from '../domain/ports';
import { PgContentItemReadRepository, PgContentRequestRepository } from './content-repositories';

@Injectable()
export class PgContentUnitOfWork implements ContentUnitOfWork {
  constructor(@Inject(DATABASE) private readonly database: VyraDatabase) {}

  async run<T>(tenantId: string, fn: (repos: ContentRepositories) => Promise<T>): Promise<T> {
    return withTenant(this.database, { tenantId }, async (tx) => {
      const repos: ContentRepositories = {
        requests: new PgContentRequestRepository(tx.client),
        items: new PgContentItemReadRepository(tx.client),
        approvalPolicy: { get: () => getApprovalPolicy(tx) },
      };
      return fn(repos);
    });
  }
}
