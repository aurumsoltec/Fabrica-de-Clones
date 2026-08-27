import type { PoolClient } from '@vyra/database';
import type { ContentRequestWriteRepository } from '../domain/ports';

/**
 * T01's write path for `content_request` — see `domain/ports.ts`'s
 * `ContentRequestWriteRepository` doc comment for why this lives in
 * `workflow` rather than going through `content`'s `ContentService`.
 */
export class PgContentRequestWriteRepository implements ContentRequestWriteRepository {
  constructor(private readonly client: PoolClient) {}

  async insert(record: {
    id: string;
    tenantId: string;
    objective: string;
    subject: string | null;
    channel: string;
    campaignId: string | null;
    references: string[];
    guidance: string | null;
    format: string | null;
    priority: string | null;
    desiredDate: string | null;
    requestedBy: string;
  }): Promise<{ id: string }> {
    const result = await this.client.query<{ id: string }>(
      `INSERT INTO content_request
         (id, tenant_id, objective, subject, channel, campaign_id, "references",
          guidance, format, priority, desired_date, requested_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12)
       RETURNING id`,
      [
        record.id, record.tenantId, record.objective, record.subject, record.channel,
        record.campaignId, JSON.stringify(record.references), record.guidance,
        record.format, record.priority, record.desiredDate, record.requestedBy,
      ],
    );
    return { id: result.rows[0]!.id };
  }
}
