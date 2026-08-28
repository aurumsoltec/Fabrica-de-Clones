import { Controller, Get, Inject } from '@nestjs/common';
import {
  API_BASE_PATH,
  CONTENT_ITEM_STATES,
  contentItemSchema,
  studioListContentItemsQuerySchema,
  studioQueuesResponseSchema,
  studioTenantViewSchema,
  type ContentItemState,
  type ContentItemView,
  type StudioListContentItemsQuery,
  type StudioQueuesResponse,
  type StudioTenantView,
} from '@vyra/contracts';
import { authenticatedRoute } from '@vyra/security';
import { withClient, withTenant, type VyraDatabase } from '@vyra/database';
import { ContractQuery } from '../../../common/pipes/contract';
import { Guard } from '../../../common/guards/route-guard.decorator';
import { DATABASE } from '../../../common/database/database.tokens';

interface TenantRow {
  id: string;
  name: string;
  slug: string;
  status: 'active' | 'suspended' | 'closed';
}

interface ContentItemRow {
  id: string;
  request_id: string;
  state: ContentItemState;
  current_script_id: string | null;
  current_render_job_id: string | null;
  media_asset_id: string | null;
  campaign_id: string | null;
  blocked_reason_code: string | null;
  state_entered_at: Date;
  created_at: Date;
  updated_at: Date;
}

function toItemView(r: ContentItemRow): ContentItemView {
  return contentItemSchema.parse({
    id: r.id,
    requestId: r.request_id,
    state: r.state,
    currentScriptId: r.current_script_id,
    currentRenderJobId: r.current_render_job_id,
    mediaAssetId: r.media_asset_id,
    campaignId: r.campaign_id,
    blockedReasonCode: r.blocked_reason_code,
    stateEnteredAt: r.state_entered_at.toISOString(),
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  });
}

/**
 * `api-contracts.md` §4 — the Studio slice of internal routes not already
 * covered by `WorkflowController`'s QA/ingestion-retry routes: tenant/
 * content-item listing (explicit `tenantId`, §4's own convention) and the
 * cross-tenant queue-depth view.
 */
@Controller(`${API_BASE_PATH}/studio`)
export class StudioOpsController {
  constructor(@Inject(DATABASE) private readonly database: VyraDatabase) {}

  @Get('tenants')
  @Guard(authenticatedRoute(['ADMIN', 'OPERATIONS_MANAGER']))
  async tenants(): Promise<{ data: StudioTenantView[] }> {
    return withClient(this.database, async (client) => {
      const result = await client.query<TenantRow>('SELECT id, name, slug, status FROM tenant ORDER BY name ASC');
      return { data: result.rows.map((r) => studioTenantViewSchema.parse(r)) };
    });
  }

  @Get('content-items')
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'api-contracts.md §4 — explicit tenantId.' }))
  async contentItems(
    @ContractQuery(studioListContentItemsQuerySchema) query: StudioListContentItemsQuery,
  ): Promise<{ data: ContentItemView[]; nextCursor: string | null }> {
    return withTenant(this.database, { tenantId: query.tenantId }, async (tx) => {
      const conditions = ['tenant_id = $1'];
      const values: unknown[] = [query.tenantId];
      if (query.state) {
        values.push(query.state);
        conditions.push(`state = $${values.length}`);
      }
      if (query.cursor) {
        const decoded = Buffer.from(query.cursor, 'base64url').toString('utf8');
        const [createdAt, id] = decoded.split('|');
        values.push(createdAt, id);
        conditions.push(`(created_at, id) < ($${values.length - 1}, $${values.length})`);
      }
      values.push(query.limit + 1);

      const result = await tx.client.query<ContentItemRow>(
        `SELECT * FROM content_item WHERE ${conditions.join(' AND ')}
          ORDER BY created_at DESC, id DESC LIMIT $${values.length}`,
        values,
      );
      const rows = result.rows.slice(0, query.limit);
      const hasMore = result.rows.length > query.limit;
      const last = rows[rows.length - 1];
      const nextCursor =
        hasMore && last ? Buffer.from(`${last.created_at.toISOString()}|${last.id}`).toString('base64url') : null;
      return { data: rows.map(toItemView), nextCursor };
    });
  }

  /**
   * `GET /studio/queues` — `observability.md` §3, read over the content-item
   * view of the pipeline rather than the raw SQS layer. No `tenantId` in the
   * contract's own signature (unlike every other Studio route): this is a
   * platform-wide operational view. `content_item.tenant_id` is `NOT NULL`
   * and RLS-forced (`database-schema.md` §2) — `platform` scope only widens
   * visibility on the two/three nullable-tenant_id tables
   * (`packages/database/src/tenant-context.ts`), so a genuine cross-tenant
   * aggregate here is built by folding one already-authorized per-tenant
   * query per known tenant, not by a broader bypass.
   */
  @Get('queues')
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER'], { note: 'observability.md §3.' }))
  async queues(): Promise<StudioQueuesResponse> {
    const tenantIds = await withClient(this.database, async (client) => {
      const result = await client.query<{ id: string }>('SELECT id FROM tenant');
      return result.rows.map((r) => r.id);
    });

    const depth = new Map<ContentItemState, number>();
    const oldest = new Map<ContentItemState, Date>();
    for (const state of CONTENT_ITEM_STATES) {
      depth.set(state, 0);
    }

    for (const tenantId of tenantIds) {
      await withTenant(this.database, { tenantId }, async (tx) => {
        const result = await tx.client.query<{ state: ContentItemState; count: string; oldest: Date }>(
          `SELECT state, count(*)::text AS count, min(state_entered_at) AS oldest
             FROM content_item GROUP BY state`,
        );
        for (const row of result.rows) {
          depth.set(row.state, (depth.get(row.state) ?? 0) + Number(row.count));
          const current = oldest.get(row.state);
          if (!current || row.oldest < current) oldest.set(row.state, row.oldest);
        }
      });
    }

    return studioQueuesResponseSchema.parse({
      data: CONTENT_ITEM_STATES.map((state) => ({
        state,
        depth: depth.get(state) ?? 0,
        oldestEnteredAt: oldest.get(state)?.toISOString() ?? null,
      })),
    });
  }
}
