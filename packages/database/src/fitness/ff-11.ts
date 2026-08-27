import type { PoolClient } from 'pg';

/**
 * FF-11 — "Ledgers and audit are append-only" (P2.07, P6.01, P6.04).
 *
 * `fitness-functions.md` FF-11: "Verifies the app role cannot mutate
 * history." The three append-only tables share the same enforcement shape —
 * `vyra_app` holds no UPDATE/DELETE privilege — so the check is one function
 * over a named list rather than three copies of the same query.
 */

/** The append-only, ledger-shaped tables FF-11 covers. */
export const APPEND_ONLY_TABLES: ReadonlyArray<{ table: string; reason: string }> = [
  { table: 'audit_record', reason: 'database-schema.md §2.1 — governance history (P2.07)' },
  { table: 'usage_ledger_entry', reason: 'usage-ledger.md §1 — sole source of consumption truth (ADR-0018)' },
  { table: 'provider_cost_entry', reason: 'provider-cost-ledger.md — VYRA cost history (ADR-0025)' },
];

export interface Ff11Violation {
  table: string;
  message: string;
}

/**
 * Run FF-11 against a live database.
 *
 * `has_table_privilege` is the authority, not a static grants dump: a
 * privilege granted through a role membership, not only a direct GRANT,
 * still shows up here, which is what "the app role cannot mutate history"
 * actually needs to mean.
 */
export async function checkFf11(client: PoolClient): Promise<Ff11Violation[]> {
  const violations: Ff11Violation[] = [];

  for (const { table } of APPEND_ONLY_TABLES) {
    const result = await client.query<{ can_update: boolean; can_delete: boolean }>(
      `SELECT has_table_privilege('vyra_app', $1, 'UPDATE') AS can_update,
              has_table_privilege('vyra_app', $1, 'DELETE') AS can_delete`,
      [table],
    );
    const row = result.rows[0];
    if (!row) {
      violations.push({ table, message: `${table} does not exist in the live schema` });
      continue;
    }
    if (row.can_update) {
      violations.push({ table, message: `${table} grants UPDATE to vyra_app; it must be append-only` });
    }
    if (row.can_delete) {
      violations.push({ table, message: `${table} grants DELETE to vyra_app; it must be append-only` });
    }
  }

  return violations;
}
