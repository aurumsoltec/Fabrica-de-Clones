import { randomUUID } from 'node:crypto';
import {
  findExistingBuckets,
  insertPerformanceSnapshot,
  withTenant,
  type SocialPlatform,
  type TenantTransaction,
  type VyraDatabase,
} from '@vyra/database';
import { isProviderError, type PublishingProvider } from '@vyra/providers';
import type { SocialConfig } from './config';
import { normalizeMetrics } from './metrics-normalize';
import { resolvePublishingProvider } from './providers';

/**
 * The metric collector — the "windowed" reconciliation loop
 * (`workflows-state-machines.md` §7, P14.02, P14.03, P14.05). Publication
 * time is `scheduled_publication.updated_at` at the moment T19 (`apps/api`)
 * marks it `published` — the same anchor `connection-health.ts`'s daily
 * quota check already reads. No new "schedule" row is written: `performance.
 * md` §3's four windows are computed relative to that anchor on every tick,
 * which is what makes AC-2 ("the window set is configuration") hold without
 * a migration when a window is added or changed.
 *
 * A "gap" (`performance.md` §5) is the *absence* of a `performance_snapshot`
 * row once a window's retry budget elapses — never a fabricated or
 * null-heavy row. `content_item.state`/`WorkflowEngine` are untouched by
 * this module: collection is a pure read-then-append against
 * `performance_snapshot`, the same cross-process-gap shape as
 * `render-reconciler.ts` and `dispatcher.ts`.
 */

export interface CollectionCandidate {
  publicationId: string;
  channelId: string;
  platform: SocialPlatform;
  externalPostId: string;
  publishedAt: Date;
}

export async function findPublishedCandidates(tx: TenantTransaction, limit: number): Promise<CollectionCandidate[]> {
  const result = await tx.client.query<{
    id: string;
    channel_id: string;
    platform: SocialPlatform;
    external_post_id: string;
    updated_at: Date;
  }>(
    `SELECT sp.id, sp.channel_id, sc.platform, sp.external_post_id, sp.updated_at
       FROM scheduled_publication sp
       JOIN social_connection sc ON sc.tenant_id = sp.tenant_id AND sc.id = sp.channel_id
      WHERE sp.tenant_id = $1 AND sp.status = 'published' AND sp.external_post_id IS NOT NULL
      ORDER BY sp.updated_at ASC
      LIMIT $2`,
    [tx.tenantId, limit],
  );
  return result.rows.map((r) => ({
    publicationId: r.id,
    channelId: r.channel_id,
    platform: r.platform,
    externalPostId: r.external_post_id,
    publishedAt: r.updated_at,
  }));
}

export type WindowOutcome =
  | { outcome: 'collected'; publicationId: string; bucket: string }
  | { outcome: 'gap'; publicationId: string; bucket: string }
  | { outcome: 'retry_pending'; publicationId: string; bucket: string; errorClass: string }
  | { outcome: 'not_due'; publicationId: string; bucket: string }
  | { outcome: 'already_collected'; publicationId: string; bucket: string };

export interface CollectDueWindowsOptions {
  config: SocialConfig;
  resolveProvider?: (platform: SocialPlatform) => PublishingProvider;
  now?: () => number;
}

/**
 * P14.05 AC-4 — a gap or failure in one window never blocks another: every
 * configured window for this publication is evaluated independently, in
 * its own try/catch, in one pass.
 */
export async function collectDueWindows(
  tx: TenantTransaction,
  candidate: CollectionCandidate,
  options: CollectDueWindowsOptions,
): Promise<WindowOutcome[]> {
  const now = options.now ?? Date.now;
  const existing = await findExistingBuckets(tx.client, tx.tenantId, candidate.publicationId);
  const resolveProvider = options.resolveProvider ?? ((p) => resolvePublishingProvider(p, options.config));
  const provider = resolveProvider(candidate.platform);
  const outcomes: WindowOutcome[] = [];

  for (const window of options.config.performanceCollectionWindows) {
    if (existing.has(window.bucket)) {
      outcomes.push({ outcome: 'already_collected', publicationId: candidate.publicationId, bucket: window.bucket });
      continue;
    }
    const dueAt = candidate.publishedAt.getTime() + window.offsetMs;
    if (now() < dueAt) {
      outcomes.push({ outcome: 'not_due', publicationId: candidate.publicationId, bucket: window.bucket });
      continue;
    }
    // P14.05 AC-2/AC-3 — retry within the window's own budget; once it
    // elapses with still no row, this is a permanent gap: no further
    // provider call is made for this bucket.
    if (now() > dueAt + options.config.performanceCollectionRetryBudgetMs) {
      outcomes.push({ outcome: 'gap', publicationId: candidate.publicationId, bucket: window.bucket });
      continue;
    }

    try {
      const raw = await provider.fetchMetrics({
        vendor: candidate.platform === 'tiktok' ? 'tiktok' : 'meta',
        externalId: candidate.externalPostId,
      });
      const normalized = normalizeMetrics(candidate.platform, raw);
      await insertPerformanceSnapshot(tx.client, {
        id: randomUUID(),
        tenantId: tx.tenantId,
        publicationId: candidate.publicationId,
        platform: candidate.platform,
        externalContentId: candidate.externalPostId,
        capturedAt: new Date(raw.capturedAt),
        capturedBucket: window.bucket,
        rawPayload: raw.values,
        ...normalized,
      });
      outcomes.push({ outcome: 'collected', publicationId: candidate.publicationId, bucket: window.bucket });
    } catch (error) {
      const errorClass = isProviderError(error) ? error.errorClass : 'unknown';
      outcomes.push({ outcome: 'retry_pending', publicationId: candidate.publicationId, bucket: window.bucket, errorClass });
    }
  }

  return outcomes;
}

export async function collectDuePerformanceSnapshots(
  db: VyraDatabase,
  tenantId: string,
  options: CollectDueWindowsOptions,
): Promise<WindowOutcome[]> {
  const outcomes: WindowOutcome[] = [];
  await withTenant(db, { tenantId }, async (tx) => {
    const candidates = await findPublishedCandidates(tx, options.config.performanceCollectorBatchLimit);
    for (const candidate of candidates) {
      outcomes.push(...(await collectDueWindows(tx, candidate, options)));
    }
  });
  return outcomes;
}
