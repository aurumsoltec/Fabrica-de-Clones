import { index, pgEnum, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';

/**
 * Tenancy tables — `database-schema.md` §3.1 (P2.03).
 *
 * `tenant` is **platform-owned** per §2: no `tenant_id`, no RLS.
 * `membership` is **client-owned**: `tenant_id NOT NULL`, RLS enabled and
 * forced, isolation policy, composite index and grants — all mandated together
 * by `migrations.md` §2 and applied in migration 0002.
 */

export const tenantStatus = pgEnum('tenant_status', ['active', 'suspended', 'closed']);
export const membershipRole = pgEnum('membership_role', ['owner', 'admin', 'member']);

/** Platform-owned (§2). Deliberately has no `tenant_id` and no RLS policy. */
export const tenant = pgTable('tenant', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  status: tenantStatus('status').notNull().default('active'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Client-owned. Every row is tenant-scoped and reachable only through the
 * tenant GUC (P2.05, P2.06).
 *
 * The MVP limit of one portal user per tenant is **policy, not schema**
 * (brief §7, P2.03 AC-3): the unique constraint is `(tenant_id, user_id)`, which
 * prevents a duplicate membership but deliberately permits a second user, so the
 * limit can be lifted without a destructive migration.
 */
export const membership = pgTable(
  'membership',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenant.id),
    userId: uuid('user_id').notNull(),
    role: membershipRole('role').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('membership_tenant_id_user_id_key').on(table.tenantId, table.userId),
    index('membership_tenant_user_idx').on(table.tenantId, table.userId),
  ],
);

export type Tenant = typeof tenant.$inferSelect;
export type Membership = typeof membership.$inferSelect;
