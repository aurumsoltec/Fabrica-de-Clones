import type { PoolClient } from 'pg';
import { SET_LOCAL_ROLE_SQL, type VyraDatabase } from './pool';

/**
 * `TenantContext` — the sole sanctioned data access path (P2.06).
 *
 * `architecture.md` §5 and `database-schema.md` §2: every transaction opens with
 * `SET LOCAL vyra.tenant_id`, which is transaction-scoped and therefore
 * pooling-safe. A statement issued outside this primitive runs with no GUC set,
 * and the RLS policies then match nothing — it returns zero rows rather than
 * leaking, but it is still a bug, so `assertInTenantContext` exists to make it
 * loud rather than silently empty.
 *
 * The GUC is set with `set_config($1, $2, true)` rather than `SET LOCAL x = '…'`
 * because the latter cannot take a bind parameter and therefore forces string
 * interpolation — which FF-22 rejects, and which would be a tenant-id injection
 * vector on the one value that must never be attacker-controlled.
 */

export const TENANT_GUC = 'vyra.tenant_id';
export const SCOPE_GUC = 'vyra.scope';

/** `vyra.scope` values. `platform` is §2.1's nullable-tenant escape hatch. */
export type VyraScope = 'tenant' | 'platform';

export interface TenantContextOptions {
  /**
   * The tenant every statement in this transaction is scoped to.
   *
   * Never taken from client input: `api-contracts.md` §1 derives it server-side
   * from the session, which is what removes the IDOR class (T-04).
   */
  tenantId: string;
  /**
   * Set `vyra.scope = 'platform'` for this transaction.
   *
   * Only internal/administrative code paths that have already passed an
   * internal-role authorization check may set this (§2.1). It widens visibility
   * to platform-level rows on the three nullable-`tenant_id` tables — never to
   * another tenant's rows.
   */
  scope?: VyraScope;
}

/** The handle a repository receives. Deliberately not the raw pool. */
export interface TenantTransaction {
  readonly client: PoolClient;
  readonly tenantId: string;
  readonly scope: VyraScope;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Async-local record of the active tenant, used to reject nested widening (AC-3)
 * and to answer "am I inside a context?" without threading a flag everywhere.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
const storage = new AsyncLocalStorage<{ tenantId: string; scope: VyraScope }>();

export const currentTenantId = (): string | undefined => storage.getStore()?.tenantId;
export const currentScope = (): VyraScope | undefined => storage.getStore()?.scope;

/** Thrown when data access is attempted outside a tenant context (AC-2). */
export class TenantContextRequiredError extends Error {
  constructor(operation: string) {
    super(
      `"${operation}" attempted outside a TenantContext. Every data access must run ` +
        `inside withTenant(); a statement outside it has no vyra.tenant_id set.`,
    );
    this.name = 'TenantContextRequiredError';
  }
}

/** Thrown when a nested context tries to widen scope to another tenant (AC-3). */
export class TenantScopeWideningError extends Error {
  constructor(outer: string, inner: string) {
    super(
      `Nested TenantContext tried to switch tenant from ${outer} to ${inner}. ` +
        `A nested context may only re-enter the same tenant.`,
    );
    this.name = 'TenantScopeWideningError';
  }
}

/**
 * The repository base guard (AC-2).
 *
 * A repository calls this before touching the database, so data access outside
 * the primitive is *rejected* rather than merely discouraged.
 */
export function assertInTenantContext(operation: string): void {
  if (storage.getStore() === undefined) throw new TenantContextRequiredError(operation);
}

/**
 * Open a transaction with the tenant GUC set, and reset it on exit — including
 * on error (AC-1).
 *
 * `SET LOCAL` is scoped to the transaction, so COMMIT or ROLLBACK discards it
 * and the connection returns to the pool carrying nothing. That is why the GUC
 * is set with `is_local => true` rather than session-wide: a pooled connection
 * that kept a tenant id would serve it to the next borrower.
 *
 * Usable from HTTP request handling and from background job execution alike
 * (AC-4): it takes a database handle and a tenant id, and knows nothing about
 * either caller.
 */
export async function withTenant<T>(
  database: VyraDatabase,
  options: TenantContextOptions,
  fn: (tx: TenantTransaction) => Promise<T>,
): Promise<T> {
  const { tenantId } = options;
  const scope: VyraScope = options.scope ?? 'tenant';

  if (!UUID.test(tenantId)) {
    // A malformed tenant id must never reach set_config: it would be a parse
    // error at best, and it signals the value came from somewhere untrusted.
    throw new TypeError('tenantId must be a UUID');
  }

  // AC-3 — a nested context may re-enter the same tenant, never another one.
  const outer = storage.getStore();
  if (outer && outer.tenantId !== tenantId) {
    throw new TenantScopeWideningError(outer.tenantId, tenantId);
  }

  const client = await database.pool.connect();
  try {
    await client.query('BEGIN');
    try {
      // Drop to the declared role for this transaction.
      //
      // Without this the pool's `role` would be decorative: a connection that
      // authenticates as an owner or superuser bypasses RLS entirely, and
      // `database-schema.md` §2 depends on the application role being neither.
      // `SET LOCAL` scopes it to the transaction, so a pooled connection never
      // carries a role between borrowers.
      await client.query(SET_LOCAL_ROLE_SQL[database.role]);

      // Parameterised, per FF-22. Transaction-scoped, per §2.
      await client.query('SELECT set_config($1, $2, true)', [TENANT_GUC, tenantId]);
      if (scope === 'platform') {
        await client.query('SELECT set_config($1, $2, true)', [SCOPE_GUC, 'platform']);
      }

      const result = await storage.run({ tenantId, scope }, () =>
        fn({ client, tenantId, scope }),
      );

      await client.query('COMMIT');
      return result;
    } catch (error) {
      // ROLLBACK also discards the GUC, so the connection is clean either way.
      await client.query('ROLLBACK');
      throw error;
    }
  } finally {
    client.release();
  }
}

/**
 * Read the GUC actually in effect on a connection.
 *
 * Used by the isolation harness to assert the primitive really set it, rather
 * than trusting that it did.
 */
export async function readTenantGuc(client: PoolClient): Promise<string | null> {
  const result = await client.query<{ v: string | null }>(
    'SELECT NULLIF(current_setting($1, true), $2) AS v',
    [TENANT_GUC, ''],
  );
  return result.rows[0]?.v ?? null;
}
