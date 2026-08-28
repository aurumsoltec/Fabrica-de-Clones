import { findSocialConnectionById, withTenant, type TenantTransaction, type VyraDatabase } from '@vyra/database';
import { isProviderError, type PublishingProvider } from '@vyra/providers';
import type { SocialConfig } from './config';
import { checkConnectionHealth, checkDailyQuota } from './connection-health';
import { buildPublishRequest } from './publish-request-builder';
import { resolvePublishingProvider } from './providers';

/**
 * The publication dispatcher (P13.06, ADR-0010). Claims due
 * `scheduled_publication` rows with `FOR UPDATE SKIP LOCKED`, mirroring
 * `packages/database/src/outbox-relay.ts`'s exact two-phase shape: a
 * lightweight id scan outside any lock, then a per-row transaction that
 * holds the row lock for the duration of the claim AND the marking write
 * (`status = 'publishing'`) — the combination is what makes "concurrent
 * dispatchers never claim the same row" (AC-5) hold, since the lock is
 * released only after the claiming write has committed.
 *
 * `content_item.state` (SCHEDULED -> PUBLISHING -> PUBLISHED/FAILED) is
 * FF-06's target — this module never writes it, the same documented
 * cross-process gap as `render-reconciler.ts`: `apps/worker-social` has no
 * path to `apps/api`'s `WorkflowEngine`. `dispatchOne` performs the actual
 * platform call (the part this epic's worker owns) and returns a resolved
 * outcome; a caller with engine access drives T18 (already idempotent on
 * `publicationId`, so a redundant `markPublishing` re-affirmation here is
 * harmless) and then T19/T20 with that outcome.
 */

export interface ClaimedPublication {
  id: string;
  contentItemId: string;
  channelId: string;
  mode: 'auto' | 'manual';
}

export async function claimDuePublications(tx: TenantTransaction, limit: number): Promise<ClaimedPublication[]> {
  const claimed = await tx.client.query<{ id: string; content_item_id: string; channel_id: string; mode: 'auto' | 'manual' }>(
    `WITH due AS (
       SELECT id FROM scheduled_publication
        WHERE tenant_id = $1 AND status = 'scheduled' AND scheduled_for <= now()
        ORDER BY scheduled_for ASC
        LIMIT $2
        FOR UPDATE SKIP LOCKED
     )
     UPDATE scheduled_publication sp
        SET status = 'publishing', updated_at = now()
       FROM due
      WHERE sp.id = due.id
      RETURNING sp.id, sp.content_item_id, sp.channel_id, sp.mode`,
    [tx.tenantId, limit],
  );
  return claimed.rows.map((r) => ({ id: r.id, contentItemId: r.content_item_id, channelId: r.channel_id, mode: r.mode }));
}

export type DispatchOutcome =
  | { outcome: 'published'; publicationId: string; externalPostId: string }
  | { outcome: 'failed'; publicationId: string; errorClass: string }
  | { outcome: 'blocked'; publicationId: string; reason: string };

export interface DispatchOneOptions {
  config: SocialConfig;
  resolveProvider?: (platform: 'instagram' | 'facebook' | 'tiktok') => PublishingProvider;
}

/** Re-runs pre-flight (AC-3: token valid, connection healthy, quota available) and calls the real adapter. */
export async function dispatchOne(
  tx: TenantTransaction,
  claimed: ClaimedPublication,
  options: DispatchOneOptions,
): Promise<DispatchOutcome> {
  const connection = await findSocialConnectionById(tx.client, tx.tenantId, claimed.channelId);
  const health = checkConnectionHealth(connection);
  if (!health.ok) return { outcome: 'blocked', publicationId: claimed.id, reason: health.reason! };

  const quota = await checkDailyQuota(tx, connection!, options.config);
  if (!quota.ok) return { outcome: 'blocked', publicationId: claimed.id, reason: quota.reason! };

  const resolveProvider = options.resolveProvider ?? ((p) => resolvePublishingProvider(p, options.config));
  const provider = resolveProvider(connection!.platform);

  try {
    const request = await buildPublishRequest(tx, { contentItemId: claimed.contentItemId, publicationId: claimed.id, connection: connection! });
    const posted = await provider.publish(request);
    return { outcome: 'published', publicationId: claimed.id, externalPostId: posted.externalId };
  } catch (error) {
    if (isProviderError(error)) return { outcome: 'failed', publicationId: claimed.id, errorClass: error.errorClass };
    return { outcome: 'failed', publicationId: claimed.id, errorClass: 'unknown' };
  }
}

export async function dispatchDuePublications(
  db: VyraDatabase,
  tenantId: string,
  options: DispatchOneOptions,
): Promise<DispatchOutcome[]> {
  const outcomes: DispatchOutcome[] = [];
  await withTenant(db, { tenantId }, async (tx) => {
    const claimed = await claimDuePublications(tx, options.config.dispatcherClaimLimit);
    for (const publication of claimed) {
      outcomes.push(await dispatchOne(tx, publication, options));
    }
  });
  return outcomes;
}
