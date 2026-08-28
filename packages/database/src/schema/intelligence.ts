import { sql } from 'drizzle-orm';
import {
  bigint, check, index, integer, jsonb, pgEnum, pgTable, real, text, timestamp, unique, uuid,
} from 'drizzle-orm/pg-core';
import { tenant } from './tenancy';
import { script } from './content';

/**
 * Intelligence engine tables — `database-schema.md` §2, migration 0025
 * (P10.02, P10.03, P10.06).
 *
 * `promptTemplate`/`promptVersion`/`modelPolicy` are platform catalogue
 * (no `tenantId`, no RLS — `database-schema.md` §2 fixes exactly these three
 * names as platform-owned; `src/fitness/ff-01.ts` carries the allowlist).
 * `brandComplianceCheck` is client-owned and RLS-enforced, like every other
 * table this file does not share that exemption with.
 */

export const promptTemplate = pgTable('prompt_template', {
  id: uuid('id').primaryKey(),
  task: text('task').notNull(),
  code: text('code').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type PromptTemplate = typeof promptTemplate.$inferSelect;

/** Immutable once created (migration 0025's `prompt_version_no_update` trigger). */
export const promptVersion = pgTable(
  'prompt_version',
  {
    id: uuid('id').primaryKey(),
    templateId: uuid('template_id').notNull().references(() => promptTemplate.id),
    version: integer('version').notNull(),
    body: text('body').notNull(),
    activeFrom: timestamp('active_from', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('prompt_version_template_id_version_key').on(table.templateId, table.version),
    index('prompt_version_template_idx').on(table.templateId, table.version),
    check('prompt_version_version_positive', sql`${table.version} > 0`),
  ],
);

export type PromptVersion = typeof promptVersion.$inferSelect;

/**
 * `ModelPolicy(task, tenantId?, qualityProfile, environment)` —
 * `intelligence-engine.md` §3. No `tenantId` column: `database-schema.md` §2
 * fixes this table platform-owned; the router's `tenantId` input is accepted
 * for forward compatibility only (P10.03 story, "Out of scope: choosing
 * specific vendors" — a per-tenant override store is not introduced here).
 */
export const modelPolicy = pgTable(
  'model_policy',
  {
    id: uuid('id').primaryKey(),
    task: text('task').notNull(),
    qualityProfile: text('quality_profile').notNull(),
    environment: text('environment').notNull(),
    /** Opaque tier key ('default' | 'secondary' | 'escalation') — never a vendor model id (FF-09). */
    primaryModelRef: text('primary_model_ref').notNull(),
    fallbackModelRefs: jsonb('fallback_model_refs').notNull().default([]),
    maxTokens: integer('max_tokens').notNull(),
    temperature: real('temperature').notNull(),
    timeoutMs: integer('timeout_ms').notNull(),
    /** AC-4 — nullable; never fabricated (GATE-COST01's discipline mirrored here). */
    costCeilingMicros: bigint('cost_ceiling_micros', { mode: 'number' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('model_policy_task_quality_profile_environment_key').on(
      table.task, table.qualityProfile, table.environment,
    ),
    check('model_policy_max_tokens_positive', sql`${table.maxTokens} > 0`),
    check('model_policy_temperature_bounded', sql`${table.temperature} >= 0 AND ${table.temperature} <= 2`),
    check('model_policy_timeout_positive', sql`${table.timeoutMs} > 0`),
  ],
);

export type ModelPolicy = typeof modelPolicy.$inferSelect;

export const brandComplianceVerdict = pgEnum('brand_compliance_verdict', ['pass', 'fail']);

/** Append-only (P10.06 AC-3) — a verdict is never edited, only superseded by a later check. */
export const brandComplianceCheck = pgTable(
  'brand_compliance_check',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    scriptId: uuid('script_id').notNull().references(() => script.id),
    verdict: brandComplianceVerdict('verdict').notNull(),
    ruleVersions: jsonb('rule_versions').notNull().default({}),
    findings: jsonb('findings').notNull().default([]),
    checkedAt: timestamp('checked_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('brand_compliance_check_script_idx').on(table.tenantId, table.scriptId, table.checkedAt)],
);

export type BrandComplianceCheck = typeof brandComplianceCheck.$inferSelect;
