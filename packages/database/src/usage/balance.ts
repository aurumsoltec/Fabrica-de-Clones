import type { TenantTransaction } from '../tenant-context';

/**
 * The sanctioned derived-read path — `usage-ledger.md` §1 (P6.05 AC-3, P6.08
 * AC-3).
 *
 * This is the **only** function that answers "how much capacity remains".
 * There is no `remaining_seconds` column anywhere in this schema (FR-UC05);
 * this function runs the fold as SQL every time it is called. A future guard
 * (T08's precondition, wired in P8) reads this, never a cached column.
 *
 * The arithmetic mirrors `src/usage/ledger.ts#foldUsageBalance` exactly —
 * that module is the same rule expressed as a pure, property-tested function
 * (FF-07 part (c)) — but this is the actual production query
 * (`usage-ledger.md` §1), run against the live `entitlement` and
 * `usage_ledger_entry`/`usage_reservation` state.
 */

export interface UsageBalance {
  cycleId: string;
  entitlementSeconds: number;
  remainingSeconds: number;
}

interface BalanceRow {
  entitlement_seconds: string | number;
  remaining_seconds: string | number;
}

/**
 * Returns `null` when no `entitlement` row exists yet for the cycle — a
 * cycle with no derived entitlement has no balance to report, rather than a
 * fabricated zero.
 */
export async function getUsageBalance(
  tx: TenantTransaction,
  cycleId: string,
): Promise<UsageBalance | null> {
  const result = await tx.client.query<BalanceRow>(
    `SELECT e.entitlement_seconds AS entitlement_seconds,
            e.entitlement_seconds
            - COALESCE(SUM(l.seconds) FILTER (WHERE l.entry_type = 'commit'), 0)
            + COALESCE(SUM(l.seconds) FILTER (WHERE l.entry_type = 'adjustment' AND l.direction = 'credit'), 0)
            - COALESCE(SUM(l.seconds) FILTER (WHERE l.entry_type = 'adjustment' AND l.direction = 'debit'), 0)
            - COALESCE((
                SELECT SUM(r.seconds) FROM usage_reservation r
                 WHERE r.tenant_id = e.tenant_id AND r.cycle_id = e.cycle_id AND r.status = 'held'
              ), 0) AS remaining_seconds
       FROM entitlement e
       LEFT JOIN usage_ledger_entry l
              ON l.tenant_id = e.tenant_id AND l.cycle_id = e.cycle_id
      WHERE e.tenant_id = $1 AND e.cycle_id = $2
      GROUP BY e.entitlement_seconds, e.tenant_id, e.cycle_id`,
    [tx.tenantId, cycleId],
  );

  const row = result.rows[0];
  if (!row) return null;

  return {
    cycleId,
    entitlementSeconds: Number(row.entitlement_seconds),
    remainingSeconds: Number(row.remaining_seconds),
  };
}
