import { Inject, Injectable } from '@nestjs/common';
import { withTenant, type VyraDatabase } from '@vyra/database';
import { DATABASE } from '../../../common/database/database.tokens';
import type { GovernanceRepositories, GovernanceUnitOfWork } from '../domain/ports';
import { PgConsentRepository, PgGovernanceAuditWriter, PgIdentityOwnerRepository } from './governance-repositories';

@Injectable()
export class PgGovernanceUnitOfWork implements GovernanceUnitOfWork {
  constructor(@Inject(DATABASE) private readonly database: VyraDatabase) {}

  async run<T>(tenantId: string, fn: (repos: GovernanceRepositories) => Promise<T>): Promise<T> {
    return withTenant(this.database, { tenantId }, async (tx) => {
      const repos: GovernanceRepositories = {
        identityOwners: new PgIdentityOwnerRepository(tx.client),
        consents: new PgConsentRepository(tx.client),
        audit: new PgGovernanceAuditWriter(tx.client),
      };
      return fn(repos);
    });
  }
}
