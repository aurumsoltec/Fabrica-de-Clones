import { sql } from 'drizzle-orm';
import {
  boolean, customType, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uuid,
} from 'drizzle-orm/pg-core';
import { tenant } from './tenancy';

/**
 * Identity and audit tables — `database-schema.md` §3.1 (P2.04, P2.07).
 *
 * Three tenancy classifications appear here:
 *   `user`         platform-owned (§2)
 *   `session`      nullable `tenant_id` (§2.1, ACR-002)
 *   `audit_record` nullable `tenant_id` (§2.1), append-only (FF-11)
 */

const citext = customType<{ data: string }>({ dataType: () => 'citext' });
const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });
const inet = customType<{ data: string }>({ dataType: () => 'inet' });

export const userStatus = pgEnum('user_status', ['active', 'suspended', 'locked', 'closed']);
export const userType = pgEnum('user_type', ['portal', 'internal']);

/** Platform-owned (§2): no `tenant_id`, no RLS. */
export const user = pgTable('user', {
  id: uuid('id').primaryKey(),
  email: citext('email').notNull().unique(),
  /** Argon2id hash. No plaintext and no reversible field exists (AC-1). */
  passwordHash: text('password_hash').notNull(),
  status: userStatus('status').notNull().default('active'),
  type: userType('type').notNull().default('portal'),
  mfaEnrolled: boolean('mfa_enrolled').notNull().default(false),
  mfaSecretEncrypted: bytea('mfa_secret_encrypted'),
  failedAttempts: integer('failed_attempts').notNull().default(0),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Nullable `tenant_id` — sanctioned by §2.1 (ACR-002).
 *
 * NULL until a tenant is selected, and permanently NULL for internal staff.
 * `id` is the SHA-256 of the raw token; the raw value lives only in the cookie
 * (§3.1), so a database read never yields a usable session token (AC-2).
 */
export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey(),
    userId: uuid('user_id').notNull().references(() => user.id),
    tenantId: uuid('tenant_id').references(() => tenant.id),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    /** Explicit revocation marker; a session is revocable server-side (AC-2). */
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    ip: inet('ip'),
    userAgent: text('user_agent'),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('session_user_active_idx').on(table.userId).where(sql`revoked_at IS NULL`),
    index('session_tenant_idx').on(table.tenantId, table.userId),
  ],
);

/** Nullable `tenant_id` (§2.1) and append-only (FF-11). */
export const auditRecord = pgTable(
  'audit_record',
  {
    id: uuid('id').primaryKey(),
    /** NULL = platform-level action (§2.1). */
    tenantId: uuid('tenant_id').references(() => tenant.id),
    actorUserId: uuid('actor_user_id').references(() => user.id),
    actorType: userType('actor_type').notNull(),
    action: text('action').notNull(),
    subjectType: text('subject_type').notNull(),
    subjectId: text('subject_id').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
    correlationId: text('correlation_id'),
    /** Versions active at the time, so the row stays interpretable (AC-1). */
    subjectVersion: integer('subject_version'),
    policyVersion: text('policy_version'),
    metadata: jsonb('metadata').notNull().default({}),
    /** Retention shape only; enforcement is P16.04 (OQ-P2-01, AC-4). */
    retainUntil: timestamp('retain_until', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('audit_record_tenant_time_idx').on(table.tenantId, table.occurredAt),
    index('audit_record_subject_idx').on(table.subjectType, table.subjectId),
  ],
);

export type User = typeof user.$inferSelect;
export type Session = typeof session.$inferSelect;
export type AuditRecord = typeof auditRecord.$inferSelect;
