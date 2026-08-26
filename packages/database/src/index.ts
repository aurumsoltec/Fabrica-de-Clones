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

export {
  MIGRATIONS_TABLE,
  checksumOf,
  loadMigrations,
  runMigrations,
  type Migration,
  type MigrationResult,
} from './migrate';

export * as schema from './schema';
