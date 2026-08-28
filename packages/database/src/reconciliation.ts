import type { VyraDatabase } from './pool';
import { PLATFORM_TENANT_ID, withTenant, type TenantTransaction } from './tenant-context';

/**
 * Reconciliation loop primitive (P7.07).
 *
 * `provider-architecture.md` §7 and `workflows-state-machines.md` §7: polling
 * is the primary completion path (ADR-0031 — a webhook is an accelerator,
 * never the sole trigger), so a "provider-pending" item must always be
 * recoverable by reconciliation, webhook or no webhook.
 *
 * This is the reusable *mechanism* — periodic, idempotent, bounded,
 * observable, retry-safe, crash-recovery re-entrant — that a concrete
 * reconciler instantiates. `generation_attempt`/`render_job` (the render and
 * ingestion reconcilers `workflows-state-machines.md` §7 names) do not exist
 * until P11, so P7 proves the harness itself rather than a domain-specific
 * instance (P7.07 story, "Out of scope: the ingestion reconciler
 * specifically, which is P11.06").
 *
 * Crash recovery (AC-3) is structural rather than a special code path: the
 * harness holds no in-memory progress between passes — every pass re-queries
 * "what is still pending" from the source, so a crash mid-pass leaves nothing
 * to recover *from*; the next pass simply re-examines the same still-pending
 * items. A single item's `reconcileOne` throwing does not abort the batch,
 * for the same reason a relay publish failure does not abort the outbox
 * drain (P7.02) — one stuck item must not block every other item's
 * reconciliation.
 */

export interface ReconciliationItem {
  id: string;
  /**
   * The provider's own job reference. `provider-architecture.md` §6:
   * reconciliation polls this — it never resubmits (AC-2), which is what
   * prevents a reconciliation pass from producing a duplicate billable
   * operation.
   */
  providerJobRef: string;
  /** When this item was last examined. `null` means never yet. */
  lastCheckedAt: Date | null;
}

export type ReconcileOneOutcome = 'resolved' | 'still-pending';

/** The port a concrete reconciler implements. */
export interface ReconciliationSource<T extends ReconciliationItem> {
  /** Items currently in a provider-pending state, oldest-checked first, bounded by `limit`. */
  findPending(tx: TenantTransaction, limit: number): Promise<T[]>;
  /** Poll the provider via `item.providerJobRef` and resolve or leave pending. Never resubmits. */
  reconcileOne(tx: TenantTransaction, item: T): Promise<ReconcileOneOutcome>;
}

export interface ReconciliationRunOptions {
  /** Items examined per pass (AC-1's "periodically", bounded). */
  limit?: number;
  /** An item pending longer than this counts toward the AC-4 stuck-item metric. */
  stuckAfterMs?: number;
  /**
   * Run this pass scoped to one tenant instead of the platform scope.
   *
   * `generation_attempt` (the render/ingestion reconciler's own target,
   * P11.06) is client-owned and RLS-enforced like any other table under
   * `database-schema.md` §2 — `scope: 'platform'` only widens visibility for
   * the §2.1 nullable-tenant exceptions, so a tenant-owned reconciliation
   * target needs one pass per tenant. A caller iterating tenants (readable
   * from the platform-owned `tenant` table) supplies this per call; omitted,
   * the pass runs platform-scoped exactly as before (P7.07's original
   * behaviour, unchanged for its existing callers).
   */
  tenantId?: string;
}

export interface ReconciliationRunResult {
  checked: number;
  resolved: number;
  stillPending: number;
  /** AC-4 — exposed as a metric so operations can act on it (P16.02). */
  stuckCount: number;
  /** Age of the oldest still-pending item, ms, or `null` when nothing is pending — the AC-4 loop-lag metric shape. */
  lagMs: number | null;
}

const DEFAULT_LIMIT = 100;
const DEFAULT_STUCK_AFTER_MS = 30 * 60 * 1000;

/**
 * Run one reconciliation pass.
 *
 * AC-1 — periodic: the caller invokes this on a schedule (e.g. the 5-minute
 * cadence `workflows-state-machines.md` §7 fixes for the render/ingestion
 * reconcilers); this function itself does one bounded pass and returns.
 */
export async function runReconciliationOnce<T extends ReconciliationItem>(
  db: VyraDatabase,
  source: ReconciliationSource<T>,
  options: ReconciliationRunOptions = {},
): Promise<ReconciliationRunResult> {
  const limit = options.limit ?? DEFAULT_LIMIT;
  const stuckAfterMs = options.stuckAfterMs ?? DEFAULT_STUCK_AFTER_MS;
  const contextOptions = options.tenantId
    ? { tenantId: options.tenantId }
    : { tenantId: PLATFORM_TENANT_ID, scope: 'platform' as const };

  const items = await withTenant(db, contextOptions, (tx) => source.findPending(tx, limit));

  let resolved = 0;
  let stillPending = 0;
  let stuckCount = 0;
  let oldestPendingMs: number | null = null;
  const now = Date.now();

  for (const item of items) {
    let outcome: ReconcileOneOutcome;
    try {
      outcome = await withTenant(db, contextOptions, (tx) => source.reconcileOne(tx, item));
    } catch {
      // One item's failure (a transient provider error, say) must not abort
      // the pass — it is simply still pending, and the next pass retries it.
      outcome = 'still-pending';
    }

    if (outcome === 'resolved') {
      resolved += 1;
      continue;
    }

    stillPending += 1;
    const age = item.lastCheckedAt ? now - item.lastCheckedAt.getTime() : Number.POSITIVE_INFINITY;
    if (age >= stuckAfterMs) stuckCount += 1;
    if (oldestPendingMs === null || age > oldestPendingMs) oldestPendingMs = age;
  }

  return { checked: items.length, resolved, stillPending, stuckCount, lagMs: oldestPendingMs };
}
