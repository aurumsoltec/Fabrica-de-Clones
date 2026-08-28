import { Inject, Injectable } from '@nestjs/common';
import { withTenant, type VyraDatabase } from '@vyra/database';
import { DATABASE } from '../../../common/database/database.tokens';
import type { IdentityRepositories, IdentityUnitOfWork } from '../domain/ports';
import { PgAuditWriter, PgSessionRepository, PgUserRepository } from './identity-repositories';

/**
 * The `withTenant` GUC still requires a syntactically valid UUID even under
 * platform scope (`packages/database`'s `TenantContext`). It is never
 * compared against for the platform-scoped tables this module writes
 * (`user` has no RLS at all; `session`/`audit_record`'s platform branch does
 * not reference `vyra.tenant_id`), so a fixed sentinel is safe and legible in
 * a query log rather than a random value that looks like a real tenant id.
 */
const PLATFORM_SENTINEL_TENANT_ID = '00000000-0000-0000-0000-000000000000';

/**
 * `IdentityUnitOfWork` over real PostgreSQL — P3.08 AC-3: an action and its
 * audit record run in the same `TenantContext` transaction, so a rollback
 * discards both.
 */
@Injectable()
export class PgIdentityUnitOfWork implements IdentityUnitOfWork {
  constructor(@Inject(DATABASE) private readonly database: VyraDatabase) {}

  async run<T>(tenantId: string | null, fn: (repos: IdentityRepositories) => Promise<T>): Promise<T> {
    const options =
      tenantId === null
        ? { tenantId: PLATFORM_SENTINEL_TENANT_ID, scope: 'platform' as const }
        : { tenantId, scope: 'tenant' as const };

    return withTenant(this.database, options, async (tx) => {
      const repos: IdentityRepositories = {
        users: new PgUserRepository(tx.client),
        sessions: new PgSessionRepository(tx.client),
        audit: new PgAuditWriter(tx.client),
      };
      return fn(repos);
    });
  }
}
