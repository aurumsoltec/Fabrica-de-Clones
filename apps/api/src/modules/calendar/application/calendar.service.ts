import { Inject, Injectable } from '@nestjs/common';
import { withClient, withTenant, type VyraDatabase } from '@vyra/database';
import type { CalendarEntry, StudioCalendarEntry } from '@vyra/contracts';
import { DATABASE } from '../../../common/database/database.tokens';

interface CalendarRow {
  id: string;
  content_item_id: string;
  channel_id: string;
  platform: 'instagram' | 'facebook' | 'tiktok';
  campaign_id: string | null;
  scheduled_for: Date;
  status: 'scheduled' | 'publishing' | 'published' | 'failed' | 'cancelled';
  mode: 'auto' | 'manual';
  external_post_id: string | null;
  last_error_class: string | null;
}

/**
 * `calendar` (module 13, `architecture.md` §4) — `api-contracts.md` §3.3,
 * P13.01. Read-only: it never writes `scheduled_publication` (that is T17
 * through `workflow`, and the dispatcher's own writes, P13.06/P13.10).
 *
 * `channel_id` joins to `social_connection` for `platform` — FR-CA01's
 * "channel" field, resolved rather than left as a bare foreign key.
 */
@Injectable()
export class CalendarService {
  constructor(@Inject(DATABASE) private readonly database: VyraDatabase) {}

  async listInRange(tenantId: string, from: Date, to: Date): Promise<CalendarEntry[]> {
    return withTenant(this.database, { tenantId }, async (tx) => {
      const result = await tx.client.query<CalendarRow>(
        `SELECT sp.id, sp.content_item_id, sp.channel_id, sc.platform, ci.campaign_id,
                sp.scheduled_for, sp.status, sp.mode, sp.external_post_id, sp.last_error_class
           FROM scheduled_publication sp
           JOIN social_connection sc ON sc.tenant_id = sp.tenant_id AND sc.id = sp.channel_id
           JOIN content_item ci ON ci.tenant_id = sp.tenant_id AND ci.id = sp.content_item_id
          WHERE sp.tenant_id = $1 AND sp.scheduled_for >= $2 AND sp.scheduled_for < $3
          ORDER BY sp.scheduled_for ASC`,
        [tenantId, from, to],
      );
      return result.rows.map(toEntry);
    });
  }

  /**
   * ADR-0037 (P22.07/P22.08) — cross-tenant fold over `listInRange`, one
   * already-authorized per-tenant query per known tenant (the `studio-ops.
   * controller.ts` `queues()` pattern), each row carrying its own
   * `tenantId` since the Portal shape has nowhere to put it.
   */
  async listAcrossTenants(from: Date, to: Date): Promise<StudioCalendarEntry[]> {
    const tenantIds = await withClient(this.database, async (client) => {
      const result = await client.query<{ id: string }>('SELECT id FROM tenant');
      return result.rows.map((r) => r.id);
    });

    const out: StudioCalendarEntry[] = [];
    for (const tenantId of tenantIds) {
      const entries = await this.listInRange(tenantId, from, to);
      for (const entry of entries) out.push({ ...entry, tenantId });
    }
    out.sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor));
    return out;
  }
}

function toEntry(r: CalendarRow): CalendarEntry {
  return {
    id: r.id,
    contentItemId: r.content_item_id,
    channelId: r.channel_id,
    platform: r.platform,
    campaignId: r.campaign_id,
    scheduledFor: r.scheduled_for.toISOString(),
    status: r.status,
    mode: r.mode,
    externalPostId: r.external_post_id,
    lastErrorClass: r.last_error_class,
  };
}
