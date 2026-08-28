import type { TenantTransaction, VyraDatabase } from '@vyra/database';
import { runReconciliationOnce, type ReconciliationItem, type ReconciliationSource } from '@vyra/database';
import type { VideoProvider } from '@vyra/providers';

/**
 * The render reconciler — `provider-architecture.md` §7 (P11.05, P11.06).
 *
 * "Attempts in a non-terminal state past their timeout are re-polled, never
 * resubmitted." Implements P7.07's generic `ReconciliationSource` against
 * `generation_attempt` — a client-owned, RLS-enforced table, so this source
 * is invoked once per tenant (`reconcileAllTenants` below), never with
 * `scope: 'platform'` (that scope does not extend to client-owned tables —
 * `database-schema.md` §2.1).
 *
 * `reconcileOne` never calls `VideoProvider.submit` (G-5, FF-32) — it polls
 * `VideoProvider.poll` only. A resolved outcome (provider terminal, success
 * or failure) is recorded here as "ready for the engine to consume"; driving
 * T11/T11a/T12 themselves is the same cross-process seam P10's T02-T04
 * intake already documents (`t01-t07.ts`) — `apps/worker-media` has no path
 * to `apps/api`'s `WorkflowEngine` (architecture.md §2.2's fixed package
 * set), so a caller with engine access performs the transition once this
 * pass reports the outcome.
 */

export interface RenderReconciliationItem extends ReconciliationItem {
  tenantId: string;
}

export type RenderOutcome = 'succeeded' | 'failed' | 'unknown';

export interface RenderReconciliationSourceOptions {
  provider: VideoProvider;
  /** Called once per resolved item, with the provider's terminal outcome — the caller drives T11/T12. */
  onResolved: (item: RenderReconciliationItem, outcome: RenderOutcome) => Promise<void>;
}

export class RenderReconciliationSource implements ReconciliationSource<RenderReconciliationItem> {
  constructor(private readonly options: RenderReconciliationSourceOptions) {}

  async findPending(tx: TenantTransaction, limit: number): Promise<RenderReconciliationItem[]> {
    const result = await tx.client.query<{
      id: string; provider_job_id: string; started_at: Date;
    }>(
      `SELECT id, provider_job_id, started_at FROM generation_attempt
        WHERE tenant_id = $1 AND kind = 'video' AND status = 'submitted' AND provider_job_id IS NOT NULL
        ORDER BY started_at ASC LIMIT $2`,
      [tx.tenantId, limit],
    );
    return result.rows.map((row) => ({
      id: row.id,
      providerJobRef: row.provider_job_id,
      lastCheckedAt: row.started_at,
      tenantId: tx.tenantId,
    }));
  }

  /** Poll only — never `submit` (G-5, FF-32's static half asserts this file never imports a submit path). */
  async reconcileOne(_tx: TenantTransaction, item: RenderReconciliationItem) {
    const state = await this.options.provider.poll({ vendor: 'mock', externalId: item.providerJobRef });
    if (state.status === 'succeeded' || state.status === 'failed') {
      await this.options.onResolved(item, state.status === 'succeeded' ? 'succeeded' : 'failed');
      return 'resolved' as const;
    }
    return 'still-pending' as const;
  }
}

/** Runs one reconciliation pass per tenant — the client-owned-table shape `runReconciliationOnce` needs (see module doc). */
export async function reconcileAllTenants(
  db: VyraDatabase,
  source: ReconciliationSource<RenderReconciliationItem>,
  options: { limit?: number; stuckAfterMs?: number } = {},
): Promise<Array<{ tenantId: string; checked: number; resolved: number; stillPending: number; stuckCount: number }>> {
  const tenants = await db.pool.query<{ id: string }>('SELECT id FROM tenant ORDER BY id');
  const results = [];
  for (const { id: tenantId } of tenants.rows) {
    const pass = await runReconciliationOnce(db, source, { ...options, tenantId });
    results.push({ tenantId, checked: pass.checked, resolved: pass.resolved, stillPending: pass.stillPending, stuckCount: pass.stuckCount });
  }
  return results;
}

/** AC-5 (P11.06) — items stuck in `INGESTING` past a threshold, for escalation (the runbook itself is P16.03). */
export interface StuckIngestingItem {
  contentItemId: string;
  tenantId: string;
  stateEnteredAt: Date;
  ageMs: number;
}

export async function findStuckIngestingItems(
  tx: TenantTransaction,
  thresholdMs: number,
): Promise<StuckIngestingItem[]> {
  const result = await tx.client.query<{ id: string; state_entered_at: Date }>(
    `SELECT id, state_entered_at FROM content_item
      WHERE tenant_id = $1 AND state = 'INGESTING' AND state_entered_at < now() - ($2 * interval '1 millisecond')`,
    [tx.tenantId, thresholdMs],
  );
  const now = Date.now();
  return result.rows.map((row) => ({
    contentItemId: row.id,
    tenantId: tx.tenantId,
    stateEnteredAt: row.state_entered_at,
    ageMs: now - row.state_entered_at.getTime(),
  }));
}
