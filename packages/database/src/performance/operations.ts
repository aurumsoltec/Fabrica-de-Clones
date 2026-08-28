import type { PoolClient } from 'pg';
import type { SocialPlatform } from '../social/operations';

/**
 * `performance_snapshot` reads/writes — `database-schema.md` §3.6, P14.01,
 * P14.03, P14.06. Function-based, `PoolClient`-parametered, mirroring
 * `social/operations.ts`: `apps/worker-social` (the metric collector)
 * writes; `apps/api` (the read path) reads. Both call through a
 * `TenantTransaction`'s `.client`, so RLS scopes every statement.
 */

export interface PerformanceSnapshotRow {
  id: string;
  tenantId: string;
  publicationId: string;
  platform: SocialPlatform;
  externalContentId: string;
  capturedAt: Date;
  capturedBucket: string;
  views: number | null;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  watchTime: number | null;
  avgWatchTime: number | null;
  engagement: number | null;
  rawPayload: Record<string, unknown>;
  createdAt: Date;
}

interface Row {
  id: string;
  tenant_id: string;
  publication_id: string;
  platform: SocialPlatform;
  external_content_id: string;
  captured_at: Date;
  captured_bucket: string;
  views: string | null;
  reach: string | null;
  likes: string | null;
  comments: string | null;
  shares: string | null;
  saves: string | null;
  watch_time: number | null;
  avg_watch_time: number | null;
  engagement: string | null;
  raw_payload: Record<string, unknown>;
  created_at: Date;
}

const COLUMNS =
  'id, tenant_id, publication_id, platform, external_content_id, captured_at, captured_bucket, ' +
  'views, reach, likes, comments, shares, saves, watch_time, avg_watch_time, engagement, raw_payload, created_at';

function toRow(r: Row): PerformanceSnapshotRow {
  const num = (v: string | null): number | null => (v === null ? null : Number(v));
  return {
    id: r.id,
    tenantId: r.tenant_id,
    publicationId: r.publication_id,
    platform: r.platform,
    externalContentId: r.external_content_id,
    capturedAt: r.captured_at,
    capturedBucket: r.captured_bucket,
    views: num(r.views),
    reach: num(r.reach),
    likes: num(r.likes),
    comments: num(r.comments),
    shares: num(r.shares),
    saves: num(r.saves),
    watchTime: r.watch_time,
    avgWatchTime: r.avg_watch_time,
    engagement: num(r.engagement),
    rawPayload: r.raw_payload,
    createdAt: r.created_at,
  };
}

export interface NormalizedMetrics {
  views: number | null;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  watchTime: number | null;
  avgWatchTime: number | null;
  engagement: number | null;
}

export interface InsertPerformanceSnapshotInput extends NormalizedMetrics {
  id: string;
  tenantId: string;
  publicationId: string;
  platform: SocialPlatform;
  externalContentId: string;
  capturedAt: Date;
  capturedBucket: string;
  rawPayload: Record<string, unknown>;
}

/**
 * P14.03 AC-2 / ADR-0030 — "handlers catch the unique violation and return
 * success": `ON CONFLICT DO NOTHING` is the statement-level equivalent, so a
 * retried collection for the same `(publication_id, captured_bucket)`
 * inserts nothing twice and updates nothing (the row is append-only —
 * I-PF2's re-normalization writes a *new* bucket, never revises this one).
 * Returns the row whether this call inserted it or a prior one did, or
 * `null` only if a concurrent call won the race in the same instant (the
 * caller only needs to know a row now exists, not which insert produced it).
 */
export async function insertPerformanceSnapshot(
  client: PoolClient,
  input: InsertPerformanceSnapshotInput,
): Promise<PerformanceSnapshotRow | null> {
  const result = await client.query<Row>(
    `INSERT INTO performance_snapshot
       (id, tenant_id, publication_id, platform, external_content_id, captured_at, captured_bucket,
        views, reach, likes, comments, shares, saves, watch_time, avg_watch_time, engagement, raw_payload)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb)
     ON CONFLICT (publication_id, captured_bucket) DO NOTHING
     RETURNING ${COLUMNS}`,
    [
      input.id,
      input.tenantId,
      input.publicationId,
      input.platform,
      input.externalContentId,
      input.capturedAt,
      input.capturedBucket,
      input.views,
      input.reach,
      input.likes,
      input.comments,
      input.shares,
      input.saves,
      input.watchTime,
      input.avgWatchTime,
      input.engagement,
      JSON.stringify(input.rawPayload),
    ],
  );
  return result.rows[0] ? toRow(result.rows[0]) : null;
}

export async function findExistingBuckets(
  client: PoolClient,
  tenantId: string,
  publicationId: string,
): Promise<Set<string>> {
  const result = await client.query<{ captured_bucket: string }>(
    `SELECT captured_bucket FROM performance_snapshot WHERE tenant_id = $1 AND publication_id = $2`,
    [tenantId, publicationId],
  );
  return new Set(result.rows.map((r) => r.captured_bucket));
}

export interface PerformanceQueryFilter {
  contentItemId?: string;
  platform?: SocialPlatform;
  window?: string;
}

/**
 * `GET /performance` — P14.06 AC-1. Reads exclusively from
 * `performance_snapshot`, joined to `scheduled_publication` only to resolve
 * `contentItemId` (a filter this table does not itself carry, `database-
 * schema.md` §3.6) — no `PublishingProvider` import anywhere on this path
 * (FF-16, P14.07).
 */
export async function listPerformanceSnapshots(
  client: PoolClient,
  tenantId: string,
  filter: PerformanceQueryFilter,
): Promise<PerformanceSnapshotRow[]> {
  const conditions = ['ps.tenant_id = $1'];
  const params: unknown[] = [tenantId];

  if (filter.contentItemId) {
    params.push(filter.contentItemId);
    conditions.push(`sp.content_item_id = $${params.length}`);
  }
  if (filter.platform) {
    params.push(filter.platform);
    conditions.push(`ps.platform = $${params.length}`);
  }
  if (filter.window) {
    params.push(filter.window);
    conditions.push(`ps.captured_bucket = $${params.length}`);
  }

  const columns = COLUMNS.split(', ').map((c) => `ps.${c}`).join(', ');
  const result = await client.query<Row>(
    `SELECT ${columns} FROM performance_snapshot ps
       JOIN scheduled_publication sp ON sp.tenant_id = ps.tenant_id AND sp.id = ps.publication_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY ps.captured_at ASC`,
    params,
  );
  return result.rows.map(toRow);
}
