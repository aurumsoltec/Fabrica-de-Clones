import { Controller, Get, Inject } from '@nestjs/common';
import {
  API_BASE_PATH,
  studioAuditQuerySchema,
  studioAuditResponseSchema,
  type StudioAuditQuery,
  type StudioAuditResponse,
} from '@vyra/contracts';
import { authenticatedRoute } from '@vyra/security';
import { withTenant, type VyraDatabase } from '@vyra/database';
import { ContractQuery } from '../../../common/pipes/contract';
import { Guard } from '../../../common/guards/route-guard.decorator';
import { DATABASE } from '../../../common/database/database.tokens';

/**
 * `GET /studio/audit?tenantId=` — ADR-0037 (P22.09 AC-1/AC-7). Kept in its
 * own file (one `@Controller` per file — the class-6 authorization-matrix
 * analyzer resolves a route's base path from the first `@Controller` it
 * finds per file). Single-tenant, RLS-scoped read — never the platform-wide
 * bypass `GET /control/audit` (SUPER_ADMIN-only) uses — so the client
 * detail Audit tab works for OPERATIONS_MANAGER, who cannot reach that
 * Control route at all.
 */
@Controller(`${API_BASE_PATH}/studio/audit`)
export class StudioAuditController {
  constructor(@Inject(DATABASE) private readonly database: VyraDatabase) {}

  @Get()
  @Guard(authenticatedRoute(['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN'], { note: 'ADR-0037 — tenant audit trail, explicit tenantId.' }))
  async list(@ContractQuery(studioAuditQuerySchema) query: StudioAuditQuery): Promise<StudioAuditResponse> {
    return withTenant(this.database, { tenantId: query.tenantId }, async (tx) => {
      const conditions = ['tenant_id = $1'];
      const values: unknown[] = [query.tenantId];
      if (query.subjectId) {
        values.push(query.subjectId);
        conditions.push(`subject_id = $${values.length}`);
      }
      if (query.cursor) {
        const decoded = Buffer.from(query.cursor, 'base64url').toString('utf8');
        const [occurredAt, id] = decoded.split('|');
        values.push(occurredAt, id);
        conditions.push(`(occurred_at, id) < ($${values.length - 1}, $${values.length})`);
      }
      values.push(query.limit + 1);

      const result = await tx.client.query<{
        id: string; tenant_id: string | null; actor_user_id: string | null;
        actor_type: 'portal' | 'internal'; action: string; subject_type: string;
        subject_id: string; occurred_at: Date; correlation_id: string | null;
        metadata: Record<string, unknown>;
      }>(
        `SELECT id, tenant_id, actor_user_id, actor_type, action, subject_type, subject_id,
                occurred_at, correlation_id, metadata
           FROM audit_record WHERE ${conditions.join(' AND ')}
          ORDER BY occurred_at DESC, id DESC LIMIT $${values.length}`,
        values,
      );
      const rows = result.rows.slice(0, query.limit);
      const hasMore = result.rows.length > query.limit;
      const last = rows[rows.length - 1];
      const nextCursor =
        hasMore && last ? Buffer.from(`${last.occurred_at.toISOString()}|${last.id}`).toString('base64url') : null;

      return studioAuditResponseSchema.parse({
        data: rows.map((r) => ({
          id: r.id,
          tenantId: r.tenant_id,
          actorUserId: r.actor_user_id,
          actorType: r.actor_type,
          action: r.action,
          subjectType: r.subject_type,
          subjectId: r.subject_id,
          occurredAt: r.occurred_at.toISOString(),
          correlationId: r.correlation_id,
          metadata: r.metadata,
        })),
        nextCursor,
      });
    });
  }
}
