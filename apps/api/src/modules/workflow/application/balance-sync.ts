import { createNotification, upsertProviderBalance, withTenant, PLATFORM_TENANT_ID, type VyraDatabase } from '@vyra/database';
import { emitMetric, newCorrelationId } from '@vyra/observability';
import type { ProviderBalanceReader } from '@vyra/providers';
import { SYSTEM_ACTOR } from '../domain/actor';
import type { WorkflowCatalog } from './catalog';
import type { WorkflowEngine } from './engine';

/**
 * The provider balance sync loop (P16.05) — `provider-cost-ledger.md` §5,
 * `workflows-state-machines.md` §7's hourly cadence. Resolves OQ-P4-01: this
 * is an operations loop, not breaker behaviour — the breaker
 * (`packages/providers`'s `executeWithResilience`) keeps reacting to call
 * outcomes; this reads the account-level balance on a schedule regardless of
 * whether any call happened.
 *
 * The caller supplies the cadence (an hourly interval is the documented
 * value, not enforced here) — the same "reconciler is a pure pass, the
 * process shell owns scheduling" shape every other loop in this codebase
 * uses (`apps/worker-social/src/social/token-refresh.ts`'s own doc comment).
 */

export interface BalanceThresholds {
  webStudioLowBalanceThresholdMicros: bigint;
  apiLowBalanceThresholdMicros: bigint;
}

export interface BalanceSyncOutcome {
  kind: 'web_studio' | 'api';
  amountMicros: bigint;
  currency: string;
  depleted: boolean;
}

/**
 * AC-2/AC-3 — reads and records each balance kind separately, never summed
 * (GATE-HG03). `provider_operational_snapshot` is platform-owned (no RLS,
 * `database-schema.md` §2), but the write still goes through `withTenant` —
 * that is what actually issues `SET LOCAL ROLE` for `db.role` (`pool.ts`'s
 * own doc comment); skipping it would run as the pool's raw connection
 * rather than `vyra_app`'s real, constrained grant.
 */
export async function syncHeyGenBalances(
  db: VyraDatabase,
  reader: ProviderBalanceReader,
  thresholds: BalanceThresholds,
  providerMode: 'mock' | 'live',
  metricNamespace: string,
): Promise<BalanceSyncOutcome[]> {
  const balances = await reader.getBalances('heygen');
  const outcomes: BalanceSyncOutcome[] = [];

  for (const balance of balances) {
    const threshold =
      balance.kind === 'web_studio' ? thresholds.webStudioLowBalanceThresholdMicros : thresholds.apiLowBalanceThresholdMicros;

    const row = await withTenant(db, { tenantId: PLATFORM_TENANT_ID, scope: 'platform' }, (tx) =>
      upsertProviderBalance(tx.client, {
        provider: 'heygen',
        balanceKind: balance.kind,
        providerMode,
        balanceMicros: BigInt(balance.amountMicros),
        balanceCurrency: balance.currency,
        balanceReason: null,
        lowBalanceThresholdMicros: threshold,
      }),
    );

    emitMetric('provider.balance.amount_micros', Number(row.balanceMicros ?? 0n), { vendor: 'heygen', kind: balance.kind }, { namespace: metricNamespace });
    emitMetric('provider.balance.depleted', row.depleted ? 1 : 0, { vendor: 'heygen', kind: balance.kind }, { namespace: metricNamespace });

    outcomes.push({
      kind: balance.kind,
      amountMicros: row.balanceMicros ?? 0n,
      currency: row.balanceCurrency ?? balance.currency,
      depleted: row.depleted,
    });
  }

  return outcomes;
}

/**
 * AC-4, EX-P16-04 — a depleted balance moves every item currently about to
 * (or already) call the provider to `BLOCKED` via T22, rather than letting
 * each one fail repeatedly against an account with no credit. Scans every
 * tenant (platform-wide: the balance is an account-level resource, not a
 * tenant one) for `RENDER_QUEUED`/`RENDERING` items — the two states that
 * submit to or poll HeyGen — and notifies each affected request's owner.
 */
export async function blockItemsForDepletedBalance(
  db: VyraDatabase,
  engine: WorkflowEngine,
  catalog: WorkflowCatalog,
): Promise<{ blockedItemIds: string[] }> {
  const tenants = await withTenant(db, { tenantId: PLATFORM_TENANT_ID, scope: 'platform' }, (tx) =>
    tx.client.query<{ id: string }>('SELECT id FROM tenant'),
  );

  const blockedItemIds: string[] = [];

  for (const { id: tenantId } of tenants.rows) {
    const affected = await withTenant(db, { tenantId }, (tx) =>
      tx.client.query<{ id: string; request_id: string }>(
        "SELECT id, request_id FROM content_item WHERE state IN ('RENDER_QUEUED', 'RENDERING')",
      ),
    );

    for (const row of affected.rows) {
      const correlationId = newCorrelationId();
      await engine.trigger(catalog.get('T22'), {
        tenantId,
        actor: SYSTEM_ACTOR,
        contentItemId: row.id,
        correlationId,
        input: { reasonCode: 'provider_balance_depleted' },
      });
      blockedItemIds.push(row.id);

      await withTenant(db, { tenantId }, async (tx) => {
        const requester = await tx.client.query<{ requested_by: string }>(
          'SELECT requested_by FROM content_request WHERE id = $1',
          [row.request_id],
        );
        const recipient = requester.rows[0]?.requested_by;
        if (recipient) {
          await createNotification(tx, {
            kind: 'low_provider_balance',
            recipientRef: recipient,
            payload: { contentItemId: row.id },
            correlationId,
          });
        }
      });
    }
  }

  return { blockedItemIds };
}
