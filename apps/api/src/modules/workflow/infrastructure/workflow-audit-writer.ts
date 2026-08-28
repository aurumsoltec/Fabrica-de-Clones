import { randomUUID } from 'node:crypto';
import type { PoolClient } from '@vyra/database';
import type { WorkflowAuditWriter } from '../domain/ports';

export class PgWorkflowAuditWriter implements WorkflowAuditWriter {
  constructor(private readonly client: PoolClient) {}

  async write(entry: {
    tenantId: string;
    actorUserId: string;
    actorType: 'portal' | 'internal';
    action: string;
    subjectId: string;
    correlationId: string | null;
    metadata: Record<string, unknown>;
  }): Promise<void> {
    await this.client.query(
      `INSERT INTO audit_record
         (id, tenant_id, actor_user_id, actor_type, action, subject_type, subject_id, correlation_id, metadata)
       VALUES ($1, $2, $3, $4, $5, 'content_item', $6, $7, $8::jsonb)`,
      [
        randomUUID(),
        entry.tenantId,
        entry.actorUserId,
        entry.actorType,
        entry.action,
        entry.subjectId,
        entry.correlationId,
        JSON.stringify(entry.metadata),
      ],
    );
  }
}
