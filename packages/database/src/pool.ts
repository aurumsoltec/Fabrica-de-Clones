import { Pool, type PoolClient } from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import {
  DEFAULT_CONNECTION_TIMEOUT_MS,
  DEFAULT_IDLE_TIMEOUT_MS,
  DEFAULT_POOL_MAX,
  databaseUrlSchema,
  type PoolOptions,
} from './config';
import * as schema from './schema';

/**
 * The only sanctioned connection source (P2.01 AC-1).
 *
 * Every data access path in VYRA goes through a `VyraDatabase` created here.
 * Nothing else may construct a `pg.Pool`: a connection opened elsewhere would
 * not carry the tenant GUC that `TenantContext` (P2.06) sets, and RLS would
 * then be enforcing against an unset `vyra.tenant_id` — which fails closed, but
 * as an error rather than as a designed path.
 */

export type VyraDrizzle = NodePgDatabase<typeof schema>;

export interface VyraDatabase {
  /** Drizzle handle. Prefer `TenantContext` over using this directly. */
  readonly db: VyraDrizzle;
  /** Underlying pool, exposed for health checks and shutdown only. */
  readonly pool: Pool;
  /** Which role this pool authenticates as. */
  readonly role: PoolOptions['role'];
  /** Round-trip check used by integration boot tests and health routes. */
  readonly ping: () => Promise<boolean>;
  /** Close every pooled connection. Idempotent. */
  readonly close: () => Promise<void>;
}

export function createDatabase(options: PoolOptions): VyraDatabase {
  const url = databaseUrlSchema.parse(options.url);

  const pool = new Pool({
    connectionString: url,
    max: options.max ?? DEFAULT_POOL_MAX,
    connectionTimeoutMillis: options.connectionTimeoutMillis ?? DEFAULT_CONNECTION_TIMEOUT_MS,
    idleTimeoutMillis: options.idleTimeoutMillis ?? DEFAULT_IDLE_TIMEOUT_MS,
    application_name: options.applicationName ?? `vyra-${options.role}`,
  });

  // A pool-level error would otherwise reach process level as an unhandled
  // 'error' event and take the process down on a transient disconnect.
  pool.on('error', () => {
    /* handled per-query; a broken idle client is discarded by pg */
  });

  const db = drizzle(pool, { schema });

  let closed = false;

  return {
    db,
    pool,
    role: options.role,
    ping: async () => {
      const result = await pool.query('SELECT 1 AS ok');
      return result.rows[0]?.ok === 1;
    },
    close: async () => {
      if (closed) return;
      closed = true;
      await pool.end();
    },
  };
}

/**
 * Run `fn` with a dedicated client checked out of the pool.
 *
 * `TenantContext` (P2.06) builds on this: the tenant GUC must be set with
 * `SET LOCAL` on the *same* connection that runs the statements, which is only
 * guaranteed by holding one client for the whole transaction (ADR-0008).
 */
export async function withClient<T>(
  database: VyraDatabase,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await database.pool.connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}
