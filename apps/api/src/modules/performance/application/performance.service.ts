import { Inject, Injectable } from '@nestjs/common';
import { listPerformanceSnapshots, withClient, withTenant, type PerformanceQueryFilter, type VyraDatabase } from '@vyra/database';
import type { PerformanceEntry, StudioPerformanceEntry } from '@vyra/contracts';
import { DATABASE } from '../../../common/database/database.tokens';

function encodeTenantCursor(createdAt: Date, id: string): string {
  return Buffer.from(`${createdAt.toISOString()}|${id}`, 'utf8').toString('base64url');
}

function decodeTenantCursor(cursor: string): { createdAt: string; id: string } {
  const [createdAt, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  if (!createdAt || !id) throw new Error(`malformed cursor: "${cursor}"`);
  return { createdAt, id };
}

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

  /**
   * ADR-0037 (P22.10) — the `queues()`-style cross-tenant fold; FF-16 holds
   * unchanged (still `performance_snapshot` only, per tenant). AC-5's
   * cursor pagination (P22 final closure) paginates over the *tenant list*
   * itself — the cross-tenant table renders one row per tenant, so a page
   * of tenants is the unit of pagination, not a page of raw snapshot rows.
   * `(created_at, id)` ordering/cursor shape matches every other list route
   * in this codebase (`content-repositories.ts`, `studio-audit.controller.ts`).
   */
  async listAcrossTenants(
    filter: PerformanceQueryFilter,
    page: { cursor?: string; limit: number },
  ): Promise<{ entries: StudioPerformanceEntry[]; pageTenantIds: string[]; nextCursor: string | null }> {
    const { tenantIds, nextCursor } = await withClient(this.database, async (client) => {
      const conditions: string[] = [];
      const values: unknown[] = [];
      if (page.cursor) {
        const { createdAt, id } = decodeTenantCursor(page.cursor);
        values.push(createdAt, id);
        conditions.push(`(created_at, id) < ($${values.length - 1}, $${values.length})`);
      }
      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      values.push(page.limit + 1);
      const result = await client.query<{ id: string; created_at: Date }>(
        `SELECT id, created_at FROM tenant ${where} ORDER BY created_at DESC, id DESC LIMIT $${values.length}`,
        values,
      );
      const rows = result.rows.slice(0, page.limit);
      const hasMore = result.rows.length > page.limit;
      const last = rows[rows.length - 1];
      return {
        tenantIds: rows.map((r) => r.id),
        nextCursor: hasMore && last ? encodeTenantCursor(last.created_at, last.id) : null,
      };
    });

    const out: StudioPerformanceEntry[] = [];
    for (const tenantId of tenantIds) {
      const entries = await this.list(tenantId, filter);
      for (const entry of entries) out.push({ ...entry, tenantId });
    }
    return { entries: out, pageTenantIds: tenantIds, nextCursor };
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
