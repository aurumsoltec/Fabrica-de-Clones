import { Inject, Injectable } from '@nestjs/common';
import { withTenant, type VyraDatabase } from '@vyra/database';
import { DATABASE } from '../../../common/database/database.tokens';
import type { DigitalTwinRepositories, DigitalTwinUnitOfWork } from '../domain/ports';
import {
  PgDigitalTwinAuditWriter,
  PgDigitalTwinRepository,
  PgProviderCapabilitySnapshotRepository,
} from './digital-twin-repositories';

@Injectable()
export class PgDigitalTwinUnitOfWork implements DigitalTwinUnitOfWork {
  constructor(@Inject(DATABASE) private readonly database: VyraDatabase) {}

  async run<T>(tenantId: string, fn: (repos: DigitalTwinRepositories) => Promise<T>): Promise<T> {
    return withTenant(this.database, { tenantId }, async (tx) => {
      const repos: DigitalTwinRepositories = {
        twins: new PgDigitalTwinRepository(tx.client),
        snapshots: new PgProviderCapabilitySnapshotRepository(tx.client),
        audit: new PgDigitalTwinAuditWriter(tx.client),
      };
      return fn(repos);
    });
  }
}
