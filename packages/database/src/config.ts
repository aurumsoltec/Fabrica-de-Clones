import { z } from 'zod';

/**
 * Database configuration (P2.01).
 *
 * `architecture.md` §8 and NFR-12 forbid environments sharing a database. The
 * environment-scoping rule itself lives in `packages/config`
 * (`environmentScoped`), which this package must not import: §2.2 makes
 * `packages/database` depend on `contracts` only. The URL is therefore validated
 * for *shape* here and for *environment scoping* by the process that loads it.
 */

/** Roles fixed by `database-schema.md` §2 and P2.02. */
export const DATABASE_ROLES = ['vyra_migrator', 'vyra_app'] as const;
export type DatabaseRole = (typeof DATABASE_ROLES)[number];

export const databaseUrlSchema = z
  .string()
  .min(1)
  .refine((value) => /^postgres(ql)?:\/\//.test(value), {
    message: 'DATABASE_URL must be a postgres:// or postgresql:// URL',
  });

export interface PoolOptions {
  /** Connection string. Never logged. */
  url: string;
  /**
   * Which role this pool connects as.
   *
   * `vyra_app` is the only role the application may use: it holds DML grants
   * only, is not the table owner and has no BYPASSRLS, so RLS applies to it
   * (`database-schema.md` §2). `vyra_migrator` is for migrations exclusively.
   */
  role: DatabaseRole;
  /** Upper bound on pooled connections. */
  max?: number;
  /** Fail fast rather than queueing forever behind an exhausted pool. */
  connectionTimeoutMillis?: number;
  idleTimeoutMillis?: number;
  /** Injected by tests. */
  applicationName?: string;
}

export const DEFAULT_POOL_MAX = 10;
export const DEFAULT_CONNECTION_TIMEOUT_MS = 5_000;
export const DEFAULT_IDLE_TIMEOUT_MS = 30_000;
