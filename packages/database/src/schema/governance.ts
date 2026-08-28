import {
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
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

/**
 * `identity_owner` — migration 0006 (P5.02 AC-1).
 *
 * The person who owns the face/voice being cloned — `prd.md` §3.1: "distinct
 * from the portal user even when they are the same human." This is the
 * entity `consent.identity_owner_id` references; `identityOwnerGrant` above
 * is the separate authorization question of *which user account* may act on
 * an identity owner's behalf.
 */
export const identityOwner = pgTable(
  'identity_owner',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    fullName: text('full_name').notNull(),
    contactRef: text('contact_ref'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('identity_owner_tenant_idx').on(table.tenantId)],
);

export type IdentityOwner = typeof identityOwner.$inferSelect;

export const consentPropagationState = pgEnum('consent_propagation_state', [
  'pending',
  'succeeded',
  'failed',
]);

/**
 * `consent` — migration 0006 (P5.01, ADR-0024).
 *
 * A first-class, versioned aggregate: `database-schema.md` §3.2. Versioned by
 * **insertion** — `consent_version` is unique per `(tenant_id,
 * identity_owner_id)` and the versioned columns are protected from mutation
 * by the `consent_versioned_fields_immutable` trigger (migration 0006). Only
 * `revoked_at` / `revocation_reason` / `propagation_state` are ever updated,
 * and only from NULL, never back (I-GV3).
 */
export const consent = pgTable(
  'consent',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    identityOwnerId: uuid('identity_owner_id').notNull().references(() => identityOwner.id),
    /** FR-ID02 authorized scope, e.g. `{ allowedUses: string[] }`. */
    scope: jsonb('scope').notNull(),
    /** FR-ID02 prohibited uses, e.g. `{ prohibitedUses: string[] }`. */
    prohibitedUses: jsonb('prohibited_uses').notNull().default([]),
    consentVersion: integer('consent_version').notNull(),
    evidenceRef: text('evidence_ref').notNull(),
    validFrom: timestamp('valid_from', { withTimezone: true }).notNull(),
    validUntil: timestamp('valid_until', { withTimezone: true }),
    grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
    grantedBy: uuid('granted_by').notNull().references(() => user.id),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revocationReason: text('revocation_reason'),
    propagationState: consentPropagationState('propagation_state'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('consent_tenant_id_identity_owner_id_consent_version_key').on(
      table.tenantId,
      table.identityOwnerId,
      table.consentVersion,
    ),
    index('consent_tenant_owner_idx').on(table.tenantId, table.identityOwnerId, table.consentVersion),
    check(
      'consent_revocation_fields_consistent',
      sql`(revoked_at IS NULL AND revocation_reason IS NULL AND propagation_state IS NULL) OR
          (revoked_at IS NOT NULL AND revocation_reason IS NOT NULL AND propagation_state IS NOT NULL)`,
    ),
    check('consent_validity_window_ordered', sql`valid_until IS NULL OR valid_until > valid_from`),
  ],
);

export type Consent = typeof consent.$inferSelect;
