import { Inject, Injectable } from '@nestjs/common';
import { withTenant, type VyraDatabase } from '@vyra/database';
import { DATABASE } from '../../../common/database/database.tokens';
import type { VoiceCloneRepositories, VoiceCloneUnitOfWork } from '../domain/ports';
import { PgVoiceCloneAuditWriter, PgVoiceCloneNotifier, PgVoiceCloneRepository } from './voice-clone-repositories';

@Injectable()
export class PgVoiceCloneUnitOfWork implements VoiceCloneUnitOfWork {
  constructor(@Inject(DATABASE) private readonly database: VyraDatabase) {}

  async run<T>(tenantId: string, fn: (repos: VoiceCloneRepositories) => Promise<T>): Promise<T> {
    return withTenant(this.database, { tenantId }, async (tx) => {
      const repos: VoiceCloneRepositories = {
        clones: new PgVoiceCloneRepository(tx.client),
        audit: new PgVoiceCloneAuditWriter(tx.client),
        notifications: new PgVoiceCloneNotifier(tx.client),
      };
      return fn(repos);
    });
  }
}
