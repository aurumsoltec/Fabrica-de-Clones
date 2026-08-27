import { index, pgTable, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { tenant } from './tenancy';
import { user } from './identity';

/**
 * `identity_owner_grant` — migration 0004 (P3.06 AC-5).
 *
 * `prd.md` §3.1: the identity owner "holds consent, revocation and deletion
 * rights", modelled distinctly from the portal user even when the same human
 * holds both. This table is that distinct grant: a tenant-scoped user may hold
 * it independently of `membership.role`, so a route guarded for
 * `identity_owner` and one guarded for `portal_user` never share an
 * authorization decision by construction.
 *
 * Client-owned (`tenant_id NOT NULL`): takes the default FF-01 tenancy policy,
 * no allowlist entry needed.
 */
export const identityOwnerGrant = pgTable(
  'identity_owner_grant',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    userId: uuid('user_id').notNull().references(() => user.id),
    grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
    grantedBy: uuid('granted_by').references(() => user.id),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    unique('identity_owner_grant_tenant_id_user_id_key').on(table.tenantId, table.userId),
    index('identity_owner_grant_tenant_user_idx').on(table.tenantId, table.userId),
    index('identity_owner_grant_active_idx').on(table.tenantId).where(sql`revoked_at IS NULL`),
  ],
);

export type IdentityOwnerGrant = typeof identityOwnerGrant.$inferSelect;
