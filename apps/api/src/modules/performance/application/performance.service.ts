import { Inject, Injectable } from '@nestjs/common';
import { listPerformanceSnapshots, withTenant, type PerformanceQueryFilter, type VyraDatabase } from '@vyra/database';
import type { PerformanceEntry } from '@vyra/contracts';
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
