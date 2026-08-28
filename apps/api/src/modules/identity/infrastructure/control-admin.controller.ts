import { Controller, Get, HttpCode, Inject, Param, Patch, Post } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  API_BASE_PATH,
  auditRecordViewSchema,
  controlAuditQuerySchema,
  controlAuditResponseSchema,
  controlIntegrationsQuerySchema,
  controlIntegrationsResponseSchema,
  controlTenantViewSchema,
  controlUserViewSchema,
  controlUsersResponseSchema,
  createTenantRequestSchema,
  cursorPaginationQuerySchema,
  providerOperationalSnapshotSchema,
  socialConnectionViewSchema,
  tenantStatusUpdateRequestSchema,
  type ControlAuditQuery,
  type ControlAuditResponse,
  type ControlIntegrationsQuery,
  type ControlIntegrationsResponse,
  type ControlTenantView,
  type ControlUsersResponse,
  type CreateTenantRequest,
  type TenantStatusUpdateRequest,
} from '@vyra/contracts';
import { currentCorrelationId } from '@vyra/observability';
import { authenticatedRoute } from '@vyra/security';
import {
  PLATFORM_TENANT_ID,
  listProviderSnapshots,
  listSocialConnections,
  withClient,
  withTenant,
  type VyraDatabase,
} from '@vyra/database';
import { ContractBody, ContractQuery } from '../../../common/pipes/contract';
import { Guard } from '../../../common/guards/route-guard.decorator';
import { CurrentSession } from './current-session.decorator';
import { type ResolvedSession } from '../application/session.service';
import { PgAuditWriter } from './identity-repositories';
import { AppError } from '../../../common/errors/app-error';
import { DATABASE } from '../../../common/database/database.tokens';

interface TenantRow {
  id: string;
  name: string;
  slug: string;
  status: 'active' | 'suspended' | 'closed';
  created_at: Date;
}

function toTenantView(r: TenantRow): ControlTenantView {
  return controlTenantViewSchema.parse({
    id: r.id,
    name: r.name,
    slug: r.slug,
    status: r.status,
    createdAt: r.created_at.toISOString(),
  });
}

/**
 * `api-contracts.md` §5 — the tenant/audit slice of Control not already
 * covered by `control.controller.ts`'s role-change/session-revoke routes.
 * `tenant` is platform-owned with no RLS (`database-schema.md` §2) — reached
 * via `withClient`, not `withTenant`; `audit_record` is nullable-tenant_id
 * (`platform` scope legitimately spans every tenant's rows, same rule
 * `ControlCommercialController.providerCosts` documents).
 */
@Controller(`${API_BASE_PATH}/control`)
export class ControlAdminController {
  constructor(@Inject(DATABASE) private readonly database: VyraDatabase) {}

  @Get('tenants')
  @Guard(authenticatedRoute(['ADMIN']))
  async listTenants(
    @ContractQuery(cursorPaginationQuerySchema) query: { cursor?: string; limit: number },
  ): Promise<{ data: ControlTenantView[]; nextCursor: string | null }> {
    return withClient(this.database, async (client) => {
      const values: unknown[] = [];
      let where = '';
      if (query.cursor) {
        const decoded = Buffer.from(query.cursor, 'base64url').toString('utf8');
        const [createdAt, id] = decoded.split('|');
        values.push(createdAt, id);
        where = `WHERE (created_at, id) < ($1, $2)`;
      }
      values.push(query.limit + 1);
      const result = await client.query<TenantRow>(
        `SELECT id, name, slug, status, created_at FROM tenant ${where}
          ORDER BY created_at DESC, id DESC LIMIT $${values.length}`,
        values,
      );
      const rows = result.rows.slice(0, query.limit);
      const hasMore = result.rows.length > query.limit;
      const last = rows[rows.length - 1];
      const nextCursor =
        hasMore && last ? Buffer.from(`${last.created_at.toISOString()}|${last.id}`).toString('base64url') : null;
      return { data: rows.map(toTenantView), nextCursor };
    });
  }

  /**
   * `GET /control/users?cursor=&limit=` — ADR-0036 (P15.19). `user` is
   * platform-owned (§2), reached via `withClient` like `listTenants` above.
   * Internal staff only — the roster `POST /control/users/{id}/roles` and
   * `POST /control/users/{id}/sessions/revoke` already act on. Never
   * `password_hash` or `mfa_secret_encrypted`.
   */
  @Get('users')
  @Guard(authenticatedRoute(['SUPER_ADMIN'], { note: 'ADR-0036 — matches the roles/sessions mutation routes.' }))
  async listUsers(
    @ContractQuery(cursorPaginationQuerySchema) query: { cursor?: string; limit: number },
  ): Promise<ControlUsersResponse> {
    return withClient(this.database, async (client) => {
      const values: unknown[] = [];
      let where = `WHERE type = 'internal'`;
      if (query.cursor) {
        const decoded = Buffer.from(query.cursor, 'base64url').toString('utf8');
        const [createdAt, id] = decoded.split('|');
        values.push(createdAt, id);
        where += ` AND (created_at, id) < ($${values.length - 1}, $${values.length})`;
      }
      values.push(query.limit + 1);
      const result = await client.query<{
        id: string; email: string; internal_role: string; status: string; mfa_enrolled: boolean; created_at: Date;
      }>(
        `SELECT id, email, internal_role, status, mfa_enrolled, created_at FROM "user" ${where}
          ORDER BY created_at DESC, id DESC LIMIT $${values.length}`,
        values,
      );
      const rows = result.rows.slice(0, query.limit);
      const hasMore = result.rows.length > query.limit;
      const last = rows[rows.length - 1];
      const nextCursor =
        hasMore && last ? Buffer.from(`${last.created_at.toISOString()}|${last.id}`).toString('base64url') : null;
      return controlUsersResponseSchema.parse({
        data: rows.map((r) =>
          controlUserViewSchema.parse({
            id: r.id,
            email: r.email,
            internalRole: r.internal_role,
            status: r.status,
            mfaEnrolled: r.mfa_enrolled,
            createdAt: r.created_at.toISOString(),
          }),
        ),
        nextCursor,
      });
    });
  }

  @Post('tenants')
  @HttpCode(201)
  @Guard(authenticatedRoute(['SUPER_ADMIN'], { note: 'api-contracts.md §5.' }))
  async createTenant(@ContractBody(createTenantRequestSchema) body: CreateTenantRequest): Promise<ControlTenantView> {
    return withClient(this.database, async (client) => {
      const existing = await client.query('SELECT 1 FROM tenant WHERE slug = $1', [body.slug]);
      if ((existing.rowCount ?? 0) > 0) {
        throw AppError.validationFailed([{ pointer: '/slug', reason: 'conflict' }]);
      }
      const result = await client.query<TenantRow>(
        `INSERT INTO tenant (id, name, slug) VALUES ($1, $2, $3)
         RETURNING id, name, slug, status, created_at`,
        [randomUUID(), body.name, body.slug],
      );
      return toTenantView(result.rows[0]!);
    });
  }

  /** "audited" per `api-contracts.md` §5's own table — the one Control mutation here that writes an `audit_record`. */
  @Patch('tenants/:id/status')
  @Guard(authenticatedRoute(['ADMIN'], { note: 'api-contracts.md §5, audited.' }))
  async updateTenantStatus(
    @CurrentSession() actor: ResolvedSession,
    @Param('id') id: string,
    @ContractBody(tenantStatusUpdateRequestSchema) body: TenantStatusUpdateRequest,
  ): Promise<ControlTenantView> {
    return withClient(this.database, async (client) => {
      const before = await client.query<{ status: string }>('SELECT status FROM tenant WHERE id = $1', [id]);
      if (before.rowCount === 0) throw AppError.notFound();

      const result = await client.query<TenantRow>(
        `UPDATE tenant SET status = $2, updated_at = now() WHERE id = $1
         RETURNING id, name, slug, status, created_at`,
        [id, body.status],
      );

      await new PgAuditWriter(client).write({
        actorUserId: actor.user.id,
        actorType: actor.user.type,
        action: 'tenant_status_changed',
        subjectType: 'tenant',
        subjectId: id,
        tenantId: null,
        correlationId: currentCorrelationId() ?? null,
        metadata: { before: before.rows[0]!.status, after: body.status },
      });

      return toTenantView(result.rows[0]!);
    });
  }

  /**
   * `GET /control/integrations?tenantId=` — ADR-0036 (P15.19). Two distinct
   * reads, never merged into one row: `platform` (platform-owned
   * `provider_operational_snapshot`, always returned) and
   * `tenantSocialConnections` (tenant-owned `social_connection`, returned
   * only when `tenantId` is given — `null` otherwise, distinct from "empty").
   * Neither source ever carries a plaintext credential.
   */
  @Get('integrations')
  @Guard(authenticatedRoute(['ADMIN'], { note: 'ADR-0036 — platform vs tenant ownership never mixed.' }))
  async integrations(
    @ContractQuery(controlIntegrationsQuerySchema) query: ControlIntegrationsQuery,
  ): Promise<ControlIntegrationsResponse> {
    const platform = await withClient(this.database, (client) => listProviderSnapshots(client));
    const tenantSocialConnections = query.tenantId
      ? await withTenant(this.database, { tenantId: query.tenantId }, (tx) =>
          listSocialConnections(tx.client, query.tenantId!),
        )
      : null;

    return controlIntegrationsResponseSchema.parse({
      platform: platform.map((s) =>
        providerOperationalSnapshotSchema.parse({
          provider: s.provider,
          providerMode: s.providerMode,
          status: s.status,
          observedAt: s.observedAt.toISOString(),
          balanceMicros: s.balanceMicros === null ? null : s.balanceMicros.toString(),
          balanceCurrency: s.balanceCurrency,
          balanceReason: s.balanceReason,
          capabilityNote: s.capabilityNote,
        }),
      ),
      tenantSocialConnections: tenantSocialConnections?.map((c) =>
        socialConnectionViewSchema.parse({
          id: c.id,
          platform: c.platform,
          externalAccountRef: c.externalAccountRef,
          scopes: c.scopes,
          status: c.status,
          tokenExpiresAt: c.tokenExpiresAt ? c.tokenExpiresAt.toISOString() : null,
          healthCheckFailedReason: c.healthCheckFailedReason,
          connectedAt: c.connectedAt.toISOString(),
        }),
      ) ?? null,
    });
  }

  @Get('audit')
  @Guard(authenticatedRoute(['SUPER_ADMIN']))
  async listAudit(
    @ContractQuery(controlAuditQuerySchema) query: ControlAuditQuery,
  ): Promise<ControlAuditResponse> {
    return withTenant(this.database, { tenantId: PLATFORM_TENANT_ID, scope: 'platform' }, async (tx) => {
      const conditions: string[] = [];
      const values: unknown[] = [];
      if (query.subjectType) {
        values.push(query.subjectType);
        conditions.push(`subject_type = $${values.length}`);
      }
      if (query.actorId) {
        values.push(query.actorId);
        conditions.push(`actor_user_id = $${values.length}`);
      }
      if (query.cursor) {
        const decoded = Buffer.from(query.cursor, 'base64url').toString('utf8');
        const [occurredAt, id] = decoded.split('|');
        values.push(occurredAt, id);
        conditions.push(`(occurred_at, id) < ($${values.length - 1}, $${values.length})`);
      }
      values.push(query.limit + 1);
      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

      const result = await tx.client.query<{
        id: string; tenant_id: string | null; actor_user_id: string | null;
        actor_type: 'portal' | 'internal'; action: string; subject_type: string;
        subject_id: string; occurred_at: Date; correlation_id: string | null;
        metadata: Record<string, unknown>;
      }>(
        `SELECT id, tenant_id, actor_user_id, actor_type, action, subject_type, subject_id,
                occurred_at, correlation_id, metadata
           FROM audit_record ${where}
          ORDER BY occurred_at DESC, id DESC LIMIT $${values.length}`,
        values,
      );
      const rows = result.rows.slice(0, query.limit);
      const hasMore = result.rows.length > query.limit;
      const last = rows[rows.length - 1];
      const nextCursor =
        hasMore && last ? Buffer.from(`${last.occurred_at.toISOString()}|${last.id}`).toString('base64url') : null;

      return controlAuditResponseSchema.parse({
        data: rows.map((r) =>
          auditRecordViewSchema.parse({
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
          }),
        ),
        nextCursor,
      });
    });
  }
}
