/**
 * @vyra/database — Drizzle schema, migrations, RLS helpers and repository
 * primitives (architecture.md §2.2).
 *
 * The package depends only on `packages/contracts`, enforced by FF-04.
 */

export {
  DATABASE_ROLES,
  DEFAULT_CONNECTION_TIMEOUT_MS,
  DEFAULT_IDLE_TIMEOUT_MS,
  DEFAULT_POOL_MAX,
  databaseUrlSchema,
  type DatabaseRole,
  type PoolOptions,
} from './config';

export { createDatabase, withClient, type VyraDatabase, type VyraDrizzle } from './pool';

/**
 * Re-exported so a consumer (e.g. `apps/api`'s repositories) can type a
 * transaction client without taking its own dependency on `pg` — this
 * package is the sole sanctioned driver owner (architecture.md §2.2).
 */
export type { PoolClient } from 'pg';

export {
  MIGRATIONS_TABLE,
  checksumOf,
  loadMigrations,
  runMigrations,
  type Migration,
  type MigrationResult,
} from './migrate';

export {
  SCOPE_GUC,
  TENANT_GUC,
  TenantContextRequiredError,
  TenantScopeWideningError,
  assertInTenantContext,
  currentScope,
  currentTenantId,
  readTenantGuc,
  withTenant,
  type TenantContextOptions,
  type TenantTransaction,
  type VyraScope,
} from './tenant-context';

export {
  NULLABLE_TENANT_TABLES,
  PLATFORM_OWNED_TABLES,
  checkFf01,
  checkNullableExceptions,
  type Ff01Violation,
} from './fitness/ff-01';

export * as schema from './schema';
