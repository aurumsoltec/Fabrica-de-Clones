import type { PoolClient } from '@vyra/database';
import type { PublicationRepository, ScheduledPublicationRecord } from '../domain/ports';

interface Row {
  id: string;
  content_item_id: string;
  channel_id: string;
  scheduled_for: Date;
  mode: 'auto' | 'manual';
  status: 'scheduled' | 'publishing' | 'published' | 'failed' | 'cancelled';
  external_post_id: string | null;
  attempt_count: number;
}
const COLUMNS = 'id, content_item_id, channel_id, scheduled_for, mode, status, external_post_id, attempt_count';
const toRecord = (r: Row): ScheduledPublicationRecord => ({
  id: r.id,
  contentItemId: r.content_item_id,
  channelId: r.channel_id,
  scheduledFor: r.scheduled_for,
  mode: r.mode,
  status: r.status,
  externalPostId: r.external_post_id,
  attemptCount: r.attempt_count,
});

/** `scheduled_publication` — T17-T20. */
export class PgPublicationRepository implements PublicationRepository {
  constructor(private readonly client: PoolClient) {}

  async insert(record: {
    id: string;
    tenantId: string;
    contentItemId: string;
    channelId: string;
    scheduledFor: Date;
    mode: 'auto' | 'manual';
  }): Promise<ScheduledPublicationRecord> {
    const result = await this.client.query<Row>(
      `INSERT INTO scheduled_publication (id, tenant_id, content_item_id, channel_id, scheduled_for, mode)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING ${COLUMNS}`,
      [record.id, record.tenantId, record.contentItemId, record.channelId, record.scheduledFor, record.mode],
    );
    return toRecord(result.rows[0]!);
  }

  async findById(tenantId: string, id: string): Promise<ScheduledPublicationRecord | null> {
    const result = await this.client.query<Row>(
      `SELECT ${COLUMNS} FROM scheduled_publication WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id],
    );
    return result.rows[0] ? toRecord(result.rows[0]) : null;
  }

  async findLiveByItemAndChannel(
    tenantId: string,
    contentItemId: string,
    channelId: string,
  ): Promise<ScheduledPublicationRecord | null> {
    const result = await this.client.query<Row>(
      `SELECT ${COLUMNS} FROM scheduled_publication
       WHERE tenant_id = $1 AND content_item_id = $2 AND channel_id = $3 AND status <> 'cancelled'`,
      [tenantId, contentItemId, channelId],
    );
    return result.rows[0] ? toRecord(result.rows[0]) : null;
  }

  async markPublishing(tenantId: string, id: string): Promise<void> {
    await this.client.query(
      `UPDATE scheduled_publication SET status = 'publishing', attempt_count = attempt_count + 1, updated_at = now()
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id],
    );
  }

  async markPublished(tenantId: string, id: string, externalPostId: string): Promise<void> {
    await this.client.query(
      `UPDATE scheduled_publication SET status = 'published', external_post_id = $3, updated_at = now()
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, externalPostId],
    );
  }

  async markFailed(tenantId: string, id: string, errorClass: string): Promise<void> {
    await this.client.query(
      `UPDATE scheduled_publication SET status = 'failed', last_error_class = $3, updated_at = now()
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, errorClass],
    );
  }

  async cancel(tenantId: string, id: string): Promise<void> {
    await this.client.query(
      `UPDATE scheduled_publication SET status = 'cancelled', updated_at = now()
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id],
    );
  }

  /**
   * ADR-0037 (P22.08 AC-4) — only a row still in `scheduled` (not yet
   * picked up by the dispatcher) may move; `null` covers both "not found"
   * and "no longer reschedulable" so the caller states one honest reason
   * rather than guessing which.
   */
  async reschedule(tenantId: string, id: string, scheduledFor: Date): Promise<ScheduledPublicationRecord | null> {
    const result = await this.client.query<Row>(
      `UPDATE scheduled_publication SET scheduled_for = $3, updated_at = now()
        WHERE tenant_id = $1 AND id = $2 AND status = 'scheduled'
        RETURNING ${COLUMNS}`,
      [tenantId, id, scheduledFor],
    );
    return result.rows[0] ? toRecord(result.rows[0]) : null;
  }
}
