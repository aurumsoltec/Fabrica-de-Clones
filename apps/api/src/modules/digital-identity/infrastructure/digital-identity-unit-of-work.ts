import { Inject, Injectable } from '@nestjs/common';
import { withTenant, type VyraDatabase } from '@vyra/database';
import { DATABASE } from '../../../common/database/database.tokens';
import type { DigitalIdentityRepositories, DigitalIdentityUnitOfWork } from '../domain/ports';
import { PgDigitalIdentityRepository, PgIdentityVersionRepository } from './digital-identity-repositories';

@Injectable()
export class PgDigitalIdentityUnitOfWork implements DigitalIdentityUnitOfWork {
  constructor(@Inject(DATABASE) private readonly database: VyraDatabase) {}

  async run<T>(tenantId: string, fn: (repos: DigitalIdentityRepositories) => Promise<T>): Promise<T> {
    return withTenant(this.database, { tenantId }, async (tx) => {
      const repos: DigitalIdentityRepositories = {
        identities: new PgDigitalIdentityRepository(tx.client),
        versions: new PgIdentityVersionRepository(tx.client),
      };
      return fn(repos);
    });
  }
}
