import type { TenantTransaction } from './tenant-context';
import type { VyraDatabase } from './pool';
import { runReconciliationOnce, type ReconciliationItem, type ReconciliationSource } from './reconciliation';
import type { VideoProvider } from '@vyra/providers';

/**
 * The render reconciler — `provider-architecture.md` §7 (P11.05, P11.06).
 *
 * ADR-0036 — moved here from `apps/worker-media/src/media/render-
 * reconciler.ts` so both `apps/worker-media` and `apps/api`'s `POST /studio/
 * generation-attempts/{id}/reconcile` (P15.13 dependency closure) call
 * exactly the same authority, never two independent implementations of the
 * same recovery logic. This is the one place `architecture.md` §2.2's
 * package table now names `packages/database`'s dependency on `packages/
 * providers` for — declared explicitly in this ADR rather than silently
 * added, and confined to this one file (every other `packages/database`
 * module still depends on `contracts` only).
 *
 * "Attempts in a non-terminal state past their timeout are re-polled, never
 * resubmitted." Implements `packages/database`'s generic
 * `ReconciliationSource` against `generation_attempt` — a client-owned,
 * RLS-enforced table, so this source is invoked once per tenant
 * (`reconcileAllTenants` below), never with `scope: 'platform'` (that scope
 * does not extend to client-owned tables — `database-schema.md` §2.1).
 *
 * `reconcileOne` never calls `VideoProvider.submit` (G-5, FF-32) — it polls
 * `VideoProvider.poll` only. A resolved outcome (provider terminal, success
 * or failure) is recorded here as "ready for the engine to consume"; the
 * caller (a `WorkflowEngine`-holding process) drives T11/T11a/T12 once this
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

/**
 * Poll one `generation_attempt` directly, outside a full reconciliation
 * pass — `POST /studio/generation-attempts/{id}/reconcile` (P15.13
 * dependency closure): an operator forcing a single re-check, not the
 * batch job `reconcileAllTenants` runs on a schedule.
 */
export async function reconcileOneAttempt(
  tx: TenantTransaction,
  provider: VideoProvider,
  attemptId: string,
): Promise<
  | { outcome: 'not_found' }
  | { outcome: 'not_pending'; status: string; contentItemId: string }
  | { outcome: 'still_pending'; contentItemId: string }
  | { outcome: 'failed'; failureClass: string | null; contentItemId: string }
  | { outcome: 'succeeded'; contentItemId: string }
> {
  const result = await tx.client.query<{ status: string; provider_job_id: string | null; content_item_id: string }>(
    `SELECT status, provider_job_id, content_item_id FROM generation_attempt WHERE tenant_id = $1 AND id = $2 AND kind = 'video'`,
    [tx.tenantId, attemptId],
  );
  const row = result.rows[0];
  if (!row) return { outcome: 'not_found' };
  const contentItemId = row.content_item_id;
  if (row.status !== 'submitted' || !row.provider_job_id) {
    return { outcome: 'not_pending', status: row.status, contentItemId };
  }

  const state = await provider.poll({ vendor: 'mock', externalId: row.provider_job_id });
  if (state.status === 'succeeded') return { outcome: 'succeeded', contentItemId };
  if (state.status === 'failed') return { outcome: 'failed', failureClass: state.failureClass ?? null, contentItemId };
  return { outcome: 'still_pending', contentItemId };
}
