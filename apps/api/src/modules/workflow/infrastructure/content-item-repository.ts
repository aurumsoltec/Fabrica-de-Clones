import type { ContentItemBlockedReason, ContentItemState } from '@vyra/contracts';
import type { PoolClient } from '@vyra/database';
import type { ContentItemRow } from '../domain/content-item';
import type { ApplyContentItemStatePatch, ContentItemRepository } from '../domain/ports';

/**
 * FF-06 (P8.11) — "content_item.state is written only by modules/workflow."
 * This is that one file: `scripts/fitness/lib/content-item-write-authority.mjs`
 * greps the rest of the tree for `UPDATE content_item` / `.update(contentItem`
 * and treats this path as the sole sanctioned exception. `applyTransition` is
 * the **only** function anywhere that issues `UPDATE content_item SET
 * state = ...` — every transition's effect calls it, never raw SQL of its own.
 */

interface ItemRow {
  id: string;
  tenant_id: string;
  request_id: string;
  state: ContentItemState;
  current_script_id: string | null;
  current_render_job_id: string | null;
  media_asset_id: string | null;
  campaign_id: string | null;
  blocked_reason_code: ContentItemBlockedReason | null;
  state_entered_at: Date;
  created_at: Date;
  updated_at: Date;
}

const toRow = (r: ItemRow): ContentItemRow => ({
  id: r.id,
  tenantId: r.tenant_id,
  requestId: r.request_id,
  state: r.state,
  currentScriptId: r.current_script_id,
  currentRenderJobId: r.current_render_job_id,
  mediaAssetId: r.media_asset_id,
  campaignId: r.campaign_id,
  blockedReasonCode: r.blocked_reason_code,
  stateEnteredAt: r.state_entered_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export class PgContentItemRepository implements ContentItemRepository {
  constructor(private readonly client: PoolClient) {}

  async insert(record: { id: string; tenantId: string; requestId: string }): Promise<ContentItemRow> {
    const result = await this.client.query<ItemRow>(
      `INSERT INTO content_item (id, tenant_id, request_id, state)
       VALUES ($1, $2, $3, 'REQUESTED')
       RETURNING *`,
      [record.id, record.tenantId, record.requestId],
    );
    return toRow(result.rows[0]!);
  }

  async findByIdForUpdate(tenantId: string, id: string): Promise<ContentItemRow | null> {
    const result = await this.client.query<ItemRow>(
      'SELECT * FROM content_item WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
      [tenantId, id],
    );
    return result.rows[0] ? toRow(result.rows[0]) : null;
  }

  async findById(tenantId: string, id: string): Promise<ContentItemRow | null> {
    const result = await this.client.query<ItemRow>(
      'SELECT * FROM content_item WHERE tenant_id = $1 AND id = $2',
      [tenantId, id],
    );
    return result.rows[0] ? toRow(result.rows[0]) : null;
  }

  async applyTransition(
    tenantId: string,
    id: string,
    patch: ApplyContentItemStatePatch,
  ): Promise<ContentItemRow> {
    const result = await this.client.query<ItemRow>(
      `UPDATE content_item SET
         state = $3,
         blocked_reason_code = $4,
         current_script_id = COALESCE($5, current_script_id),
         current_render_job_id = COALESCE($6, current_render_job_id),
         media_asset_id = COALESCE($7, media_asset_id),
         state_entered_at = CASE WHEN state IS DISTINCT FROM $3 THEN now() ELSE state_entered_at END,
         updated_at = now()
       WHERE tenant_id = $1 AND id = $2
       RETURNING *`,
      [
        tenantId,
        id,
        patch.state,
        patch.blockedReasonCode ?? null,
        patch.currentScriptId ?? null,
        patch.currentRenderJobId ?? null,
        patch.mediaAssetId ?? null,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error(`applyTransition: content_item ${id} not found`);
    return toRow(row);
  }

  async delete(tenantId: string, id: string): Promise<void> {
    await this.client.query('DELETE FROM content_item WHERE tenant_id = $1 AND id = $2', [tenantId, id]);
  }
}
