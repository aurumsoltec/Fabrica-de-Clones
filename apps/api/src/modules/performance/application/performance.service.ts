import { Inject, Injectable } from '@nestjs/common';
import { listPerformanceSnapshots, withClient, withTenant, type PerformanceQueryFilter, type VyraDatabase } from '@vyra/database';
import type { PerformanceEntry, StudioPerformanceEntry } from '@vyra/contracts';
import { DATABASE } from '../../../common/database/database.tokens';

/**
 * `performance` (module 15, `architecture.md` §4 row 15) — `api-contracts.md`
 * §3.5, P14.06. Reads exclusively from `performance_snapshot` (AC-1); no
 * import of `PublishingProvider` anywhere in this module (FF-16, P14.07) —
 * a dashboard open must never become a provider call.
 */
@Injectable()
export class PerformanceService {
  constructor(@Inject(DATABASE) private readonly database: VyraDatabase) {}

  async list(tenantId: string, filter: PerformanceQueryFilter): Promise<PerformanceEntry[]> {
    const rows = await withTenant(this.database, { tenantId }, (tx) =>
      listPerformanceSnapshots(tx.client, tenantId, filter),
    );
    return rows.map(toEntry);
  }

  /** ADR-0037 (P22.10) — the `queues()`-style cross-tenant fold; FF-16 holds unchanged (still `performance_snapshot` only, per tenant). */
  async listAcrossTenants(filter: PerformanceQueryFilter): Promise<StudioPerformanceEntry[]> {
    const tenantIds = await withClient(this.database, async (client) => {
      const result = await client.query<{ id: string }>('SELECT id FROM tenant');
      return result.rows.map((r) => r.id);
    });
    const out: StudioPerformanceEntry[] = [];
    for (const tenantId of tenantIds) {
      const entries = await this.list(tenantId, filter);
      for (const entry of entries) out.push({ ...entry, tenantId });
    }
    return out;
  }
}

function toEntry(r: Awaited<ReturnType<typeof listPerformanceSnapshots>>[number]): PerformanceEntry {
  return {
    id: r.id,
    publicationId: r.publicationId,
    platform: r.platform,
    externalContentId: r.externalContentId,
    capturedAt: r.capturedAt.toISOString(),
    capturedBucket: r.capturedBucket,
    views: r.views,
    reach: r.reach,
    likes: r.likes,
    comments: r.comments,
    shares: r.shares,
    saves: r.saves,
    watchTime: r.watchTime,
    avgWatchTime: r.avgWatchTime,
    engagement: r.engagement,
  };
}
