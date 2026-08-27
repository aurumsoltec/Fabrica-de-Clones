import {
  bigint, customType, index, integer, pgEnum, pgTable, real, text, timestamp, uuid,
} from 'drizzle-orm/pg-core';
import {
  KNOWLEDGE_FAILURE_REASONS,
  KNOWLEDGE_SOURCE_KINDS,
  KNOWLEDGE_SOURCE_ORIGINS,
  KNOWLEDGE_SOURCE_STATUSES,
} from '@vyra/contracts';
import { tenant } from './tenancy';

/**
 * Knowledge engine tables — `database-schema.md` §3.3 (P9.01, P9.03, P9.04, P9.08).
 *
 * Every table here is client-owned: `tenant_id NOT NULL`, RLS enabled and
 * forced, an isolation policy, and a `(tenant_id, ...)` composite index —
 * `migrations.md` §2's mandatory set, applied together with each table in its
 * migration.
 *
 * As with every other repository in this codebase, these Drizzle definitions
 * exist for typed row shapes; the actual reads and writes go through
 * `tx.client.query` with hand-written parameterised SQL (`../knowledge/*`),
 * exactly like `outbox.ts`, `idempotency.ts` and `webhook-events.ts`. That is
 * also why the vector column is a `customType`: no query here is ever built
 * through Drizzle's own query builder, so it only needs to describe the
 * column, not operate on it.
 */

const halfvec = customType<{ data: string; driverData: string; config: { dimensions: number } }>({
  dataType: (config) => `halfvec(${config?.dimensions ?? 8})`,
});

export const knowledgeSourceKind = pgEnum('knowledge_source_kind', KNOWLEDGE_SOURCE_KINDS);
export const knowledgeSourceStatus = pgEnum('knowledge_source_status', KNOWLEDGE_SOURCE_STATUSES);
export const knowledgeSourceOrigin = pgEnum('knowledge_source_origin', KNOWLEDGE_SOURCE_ORIGINS);
export const knowledgeFailureReason = pgEnum('knowledge_failure_reason', KNOWLEDGE_FAILURE_REASONS);

/**
 * `database-schema.md` §3.3: "id, tenant_id, kind, origin, status, version,
 * content_hash, byte_size, uploaded_by, superseded_by NULL, created_at" plus
 * the practical additions a working pipeline needs: `declared_content_type`
 * and `declared_byte_size` (known at registration, before any byte has been
 * fetched), `source_uri` (the S3 object ref or the tenant-supplied link),
 * `failure_reason` (FR-KN04 — never a generic failure) and `updated_at`.
 *
 * `content_hash` is nullable: it is computed by the ingestion worker after it
 * streams the bytes (P9.01's registration step never receives them — uploads
 * go direct-to-S3, `api-contracts.md` §3.6), not at registration time.
 */
export const knowledgeSource = pgTable(
  'knowledge_source',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    kind: knowledgeSourceKind('kind').notNull(),
    origin: knowledgeSourceOrigin('origin').notNull(),
    status: knowledgeSourceStatus('status').notNull().default('received'),
    version: integer('version').notNull().default(1),
    contentHash: text('content_hash'),
    declaredContentType: text('declared_content_type').notNull(),
    declaredByteSize: bigint('declared_byte_size', { mode: 'number' }).notNull(),
    actualByteSize: bigint('actual_byte_size', { mode: 'number' }),
    /** S3 object ref (`origin = 'upload'`) or the tenant-supplied URL (`origin = 'link'`). */
    sourceUri: text('source_uri').notNull(),
    uploadedBy: uuid('uploaded_by').notNull(),
    /** Non-NULL once a later version (or an identical-content upload) replaces this row (I-KN2). */
    supersededBy: uuid('superseded_by'),
    failureReason: knowledgeFailureReason('failure_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('knowledge_source_tenant_status_idx').on(table.tenantId, table.status),
    index('knowledge_source_tenant_created_idx').on(table.tenantId, table.createdAt),
  ],
);

/**
 * `database-schema.md` §3.3: "id, tenant_id, source_id, ordinal, text,
 * token_count, embedding halfvec(N)".
 *
 * `embedding` is `NOT NULL`: a chunk row is written only once its vector
 * exists (the embedding stage persists chunk + vector together), which is
 * what keeps this column's dimension the sole, DB-enforced backstop for
 * P9.04 AC-4 — inserting a vector of the wrong width raises a Postgres error
 * rather than storing a corrupt row.
 */
export const knowledgeChunk = pgTable(
  'knowledge_chunk',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    sourceId: uuid('source_id').notNull().references(() => knowledgeSource.id, { onDelete: 'cascade' }),
    ordinal: integer('ordinal').notNull(),
    text: text('text').notNull(),
    tokenCount: integer('token_count').notNull(),
    embedding: halfvec('embedding', { dimensions: 8 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('knowledge_chunk_tenant_source_idx').on(table.tenantId, table.sourceId),
  ],
);

/**
 * `database-schema.md` §3.3: "id, tenant_id, content_item_id, chunk_ids
 * uuid[], scores real[], retrieved_at" (P9.08).
 *
 * `content_item_id` is nullable here: P9 stops at retrieval (NG1 — no prompt
 * construction), so a trace may be recorded before P10's `content_item`
 * exists to link against. P9.08 AC-2 ("linked to the generation that consumed
 * it") is satisfied once P10 sets this field on the same row.
 */
export const retrievalTrace = pgTable(
  'retrieval_trace',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    contentItemId: uuid('content_item_id'),
    query: text('query').notNull(),
    chunkIds: uuid('chunk_ids').array().notNull(),
    scores: real('scores').array().notNull(),
    retrievedAt: timestamp('retrieved_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('retrieval_trace_tenant_time_idx').on(table.tenantId, table.retrievedAt),
    index('retrieval_trace_content_item_idx').on(table.contentItemId),
  ],
);

export type KnowledgeSourceRow = typeof knowledgeSource.$inferSelect;
export type KnowledgeChunkRow = typeof knowledgeChunk.$inferSelect;
export type RetrievalTraceRow = typeof retrievalTrace.$inferSelect;
