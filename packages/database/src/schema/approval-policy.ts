import { pgEnum, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';
import { tenant } from './tenancy';
import { user } from './identity';

/**
 * `tenant_approval_policy` — P8.09, migration 0021.
 *
 * `qaApprovalMode` deliberately does not exist here (ADR-0033, FR-AP05): VYRA
 * QA (T13) is `HUMAN_REQUIRED` and not tenant-configurable. Only the tenant's
 * own script (T05/T06) and video (T15/T16) acceptance steps are.
 */
export const approvalMode = pgEnum('approval_mode', ['MANUAL', 'AUTO']);

export const tenantApprovalPolicy = pgTable('tenant_approval_policy', {
  tenantId: uuid('tenant_id').primaryKey().references(() => tenant.id),
  scriptApprovalMode: approvalMode('script_approval_mode').notNull().default('MANUAL'),
  videoApprovalMode: approvalMode('video_approval_mode').notNull().default('MANUAL'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by').references(() => user.id),
});

export type TenantApprovalPolicy = typeof tenantApprovalPolicy.$inferSelect;
