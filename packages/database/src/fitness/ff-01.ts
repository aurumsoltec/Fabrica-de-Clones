import type { PoolClient } from 'pg';

/**
 * FF-01 — "Every client-owned table has tenancy and RLS" (P2.08).
 *
 * `fitness-functions.md` FF-01. The check enumerates tables from the **live
 * schema** (AC-1): a hand-maintained list is a list someone forgets to update,
 * which is exactly the failure mode this exists to prevent.
 *
 * Allowlist discipline (AC-4): exceptions come only from the annotated set
 * derived from `database-schema.md` §2 and §2.1. An unannotated exception fails.
 */

/** §2 — platform-owned: no `tenant_id`, no RLS. Each entry carries its reason. */
export const PLATFORM_OWNED_TABLES: ReadonlyArray<{ table: string; reason: string }> = [
  { table: 'tenant', reason: 'database-schema.md §2 — the tenant registry itself' },
  { table: 'user', reason: 'database-schema.md §2 — a user may belong to several tenants' },
  { table: 'plan', reason: 'database-schema.md §2 — platform catalogue' },
  { table: 'prompt_template', reason: 'database-schema.md §2 — platform catalogue' },
  { table: 'prompt_version', reason: 'database-schema.md §2 — platform catalogue' },
  { table: 'model_policy', reason: 'database-schema.md §2 — platform catalogue' },
  { table: 'provider_capability_snapshot', reason: 'database-schema.md §2 — platform catalogue' },
  {
    table: 'provider_operational_snapshot',
    reason: 'database-schema.md §2 (ADR-0036, P15.18) — platform integration health/balance, never tenant-owned',
  },
  { table: 'vyra_migration', reason: 'migration ledger; owned by vyra_migrator, not client data' },
  {
    table: 'idempotency_key',
    reason: 'database-schema.md §3.7 (P7.05, ADR-0030) — keyed by actor_id + route, not tenant',
  },
  {
    table: 'webhook_event',
    reason:
      'database-schema.md §3.7 (P7.06, ADR-0031) — a webhook arrives before any tenant is known',
  },
];

/**
 * §2.1 — the sanctioned nullable-`tenant_id` exceptions.
 *
 * These still require FORCE RLS and a policy; only the `NOT NULL` constraint is
 * relaxed. `session` was added by ACR-002.
 */
export const NULLABLE_TENANT_TABLES: ReadonlyArray<{ table: string; reason: string }> = [
  { table: 'audit_record', reason: 'database-schema.md §2.1 — platform-level administrative actions' },
  {
    table: 'domain_event',
    reason:
      'database-schema.md §3.7 (P7.01) — nullable for platform-level events; §2.1 exception extended',
  },
  { table: 'provider_cost_entry', reason: 'database-schema.md §2.1 — unallocable infrastructure cost' },
  { table: 'session', reason: 'database-schema.md §2.1 (ACR-002) — pre-tenant-selection and internal-staff sessions' },
];

const platformNames = new Set(PLATFORM_OWNED_TABLES.map((t) => t.table));
const nullableNames = new Set(NULLABLE_TENANT_TABLES.map((t) => t.table));

export interface Ff01Violation {
  rule:
    | 'missing-tenant-id'
    | 'rls-not-enabled'
    | 'rls-not-forced'
    | 'missing-policy'
    | 'unannotated-nullable-tenant-id';
  table: string;
  message: string;
}

interface TableRow {
  relname: string;
  relrowsecurity: boolean;
  relforcerowsecurity: boolean;
}

/**
 * Run FF-01 against a live database.
 *
 * Returns violations rather than throwing, so the caller decides how to report.
 */
export async function checkFf01(client: PoolClient): Promise<Ff01Violation[]> {
  const violations: Ff01Violation[] = [];

  // AC-1 — enumerate from the live schema.
  const tables = await client.query<TableRow>(
    `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
      ORDER BY c.relname`,
  );

  const columns = await client.query<{ table_name: string; is_nullable: string }>(
    `SELECT table_name, is_nullable
       FROM information_schema.columns
      WHERE table_schema = 'public' AND column_name = 'tenant_id'`,
  );
  const tenantColumn = new Map(columns.rows.map((r) => [r.table_name, r.is_nullable === 'YES']));

  const policies = await client.query<{ tablename: string }>(
    `SELECT DISTINCT tablename FROM pg_policies WHERE schemaname = 'public'`,
  );
  const hasPolicy = new Set(policies.rows.map((r) => r.tablename));

  for (const table of tables.rows) {
    const name = table.relname;

    // Platform-owned tables are exempt by §2, with a stated reason.
    if (platformNames.has(name)) continue;

    const nullable = tenantColumn.get(name);

    // AC-2 — a client-owned table with no tenant_id at all.
    if (nullable === undefined) {
      violations.push({
        rule: 'missing-tenant-id',
        table: name,
        message: `${name} has no tenant_id and is not an annotated platform table (database-schema.md §2)`,
      });
      continue;
    }

    // AC-4 — nullable tenant_id only where §2.1 sanctions it.
    if (nullable && !nullableNames.has(name)) {
      violations.push({
        rule: 'unannotated-nullable-tenant-id',
        table: name,
        message:
          `${name} has a nullable tenant_id but is not in the database-schema.md §2.1 ` +
          `allowlist. Adding a table there requires an ADR.`,
      });
    }

    // AC-3 — RLS enabled AND forced, plus a policy. All three are required:
    // enabled without forced leaves the owner unconstrained, and enabled
    // without a policy denies everything, which is a different bug.
    if (!table.relrowsecurity) {
      violations.push({
        rule: 'rls-not-enabled',
        table: name,
        message: `${name} does not ENABLE ROW LEVEL SECURITY`,
      });
    }
    if (!table.relforcerowsecurity) {
      violations.push({
        rule: 'rls-not-forced',
        table: name,
        message: `${name} does not FORCE ROW LEVEL SECURITY, so the table owner is unconstrained`,
      });
    }
    if (!hasPolicy.has(name)) {
      violations.push({
        rule: 'missing-policy',
        table: name,
        message: `${name} has RLS enabled but no isolation policy`,
      });
    }
  }

  return violations;
}

/** The §2.1 tables must themselves still be forced and policied. */
export async function checkNullableExceptions(client: PoolClient): Promise<Ff01Violation[]> {
  const violations: Ff01Violation[] = [];
  const rows = await client.query<TableRow>(
    `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname = ANY($1)`,
    [NULLABLE_TENANT_TABLES.map((t) => t.table)],
  );

  for (const row of rows.rows) {
    if (!row.relforcerowsecurity) {
      violations.push({
        rule: 'rls-not-forced',
        table: row.relname,
        message: `${row.relname} is a §2.1 exception and must still FORCE ROW LEVEL SECURITY`,
      });
    }
  }
  return violations;
}
