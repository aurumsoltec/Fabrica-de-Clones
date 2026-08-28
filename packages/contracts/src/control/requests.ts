import { z } from 'zod';

/**
 * `api-contracts.md` §5 — Control (administration) resources not already
 * covered by `control.controller.ts`'s existing role-change/session-revoke
 * routes.
 */

export const controlTenantViewSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  status: z.enum(['active', 'suspended', 'closed']),
  createdAt: z.string().datetime({ offset: true }),
});
export type ControlTenantView = z.infer<typeof controlTenantViewSchema>;

export const createTenantRequestSchema = z
  .object({
    name: z.string().min(1),
    slug: z
      .string()
      .min(1)
      .regex(/^[a-z0-9-]+$/, 'slug must be lowercase alphanumeric with hyphens only'),
  })
  .strict();
export type CreateTenantRequest = z.infer<typeof createTenantRequestSchema>;

export const tenantStatusUpdateRequestSchema = z
  .object({
    status: z.enum(['active', 'suspended', 'closed']),
  })
  .strict();
export type TenantStatusUpdateRequest = z.infer<typeof tenantStatusUpdateRequestSchema>;

// `GET /control/users` is not a route `api-contracts.md` §5 defines (only
// `POST /control/users/{id}/roles` and `POST /control/users/{id}/sessions/
// revoke` are) — no user-listing schema is declared here; adding one would
// be a new resource, which NG4 forbids.

// ── audit (GET /control/audit?subjectType=&actorId=) ────────────────────

export const auditRecordViewSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid().nullable(),
  actorUserId: z.string().uuid().nullable(),
  actorType: z.enum(['portal', 'internal']),
  action: z.string(),
  subjectType: z.string(),
  subjectId: z.string(),
  occurredAt: z.string().datetime({ offset: true }),
  correlationId: z.string().nullable(),
  metadata: z.record(z.unknown()),
});
export type AuditRecordView = z.infer<typeof auditRecordViewSchema>;

export const controlAuditQuerySchema = z.object({
  subjectType: z.string().min(1).optional(),
  actorId: z.string().uuid().optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type ControlAuditQuery = z.infer<typeof controlAuditQuerySchema>;

export const controlAuditResponseSchema = z.object({
  data: z.array(auditRecordViewSchema),
  nextCursor: z.string().nullable(),
});
export type ControlAuditResponse = z.infer<typeof controlAuditResponseSchema>;
