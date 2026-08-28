import { z } from 'zod';
import { contentItemStateSchema } from '../content/content-item';

/**
 * `api-contracts.md` §4 — internal (Studio) resources. Every route here
 * accepts an explicit `tenantId` and requires an internal role
 * (§4's own rule), unlike every Portal route in this package.
 */

export const studioTenantViewSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  status: z.enum(['active', 'suspended', 'closed']),
});
export type StudioTenantView = z.infer<typeof studioTenantViewSchema>;

export const studioListContentItemsQuerySchema = z.object({
  tenantId: z.string().uuid(),
  state: contentItemStateSchema.optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type StudioListContentItemsQuery = z.infer<typeof studioListContentItemsQuerySchema>;

/** `GET /studio/queues` — observability.md §3's queue metrics, read over the content-item view of the pipeline (not the raw SQS layer). */
export const studioQueueDepthSchema = z.object({
  state: contentItemStateSchema,
  depth: z.number().int().nonnegative(),
  /** ISO 8601 — null when the state is currently empty. */
  oldestEnteredAt: z.string().datetime({ offset: true }).nullable(),
});
export type StudioQueueDepth = z.infer<typeof studioQueueDepthSchema>;

/**
 * ADR-0036 — the other two `observability.md` §3 metrics (in-flight, DLQ
 * depth) are per raw SQS queue (the nine `QUEUE_NAMES`), a different
 * dimension from `studioQueueDepthSchema`'s per-`content_item`-state rows
 * — reported as a second, separate array rather than forced onto the same
 * row shape. `available: false` (never a fabricated `0`) when the queue is
 * not yet provisioned or SQS is unreachable (`P17.06` provisions real
 * per-environment queues; it has not shipped yet).
 */
export const sqsQueueMetricsSchema = z.discriminatedUnion('available', [
  z.object({
    queue: z.string(),
    available: z.literal(true),
    depth: z.number().int().nonnegative(),
    inFlight: z.number().int().nonnegative(),
    dlqDepth: z.number().int().nonnegative(),
  }),
  z.object({
    queue: z.string(),
    available: z.literal(false),
    reason: z.string(),
  }),
]);
export type SqsQueueMetrics = z.infer<typeof sqsQueueMetricsSchema>;

export const studioQueuesResponseSchema = z.object({
  data: z.array(studioQueueDepthSchema),
  sqsQueues: z.array(sqsQueueMetricsSchema),
});
export type StudioQueuesResponse = z.infer<typeof studioQueuesResponseSchema>;

/**
 * `GET /studio/qa-queue` — ADR-0036 (P15.14 dependency closure): a
 * projection of `content_item` rows in the `QA` state (FR-S06), never a new
 * entity. Cross-tenant like `GET /studio/queues` — a QA reviewer's queue is
 * not scoped to one tenant — so each row names its own `tenantId`, which
 * the caller must then pass to `POST /studio/content-items/{id}/qa`.
 */
export const studioQaQueueItemSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  campaignId: z.string().uuid().nullable(),
  stateEnteredAt: z.string().datetime({ offset: true }),
});
export type StudioQaQueueItem = z.infer<typeof studioQaQueueItemSchema>;

export const studioQaQueueResponseSchema = z.object({
  data: z.array(studioQaQueueItemSchema),
});
export type StudioQaQueueResponse = z.infer<typeof studioQaQueueResponseSchema>;

/**
 * `POST /studio/generation-attempts/{id}/reconcile` — ADR-0036 (P15.13
 * dependency closure, T11/T12). A forced single re-poll, calling the same
 * `RenderReconciliationSource`/`reconcileOneAttempt` authority
 * `apps/worker-media`'s own scheduled pass uses (`packages/database/src/
 * render-reconciliation.ts`) — never a second implementation.
 *
 * `outcome: 'succeeded'` deliberately does not drive T11 here: T11 requires
 * `producedDurationSeconds`, which `VideoProvider.poll()`'s response never
 * carries (only `fetchAsset()`'s byte stream does, and even that has no
 * duration) — inventing one would be exactly the silent financial/product
 * fact this ADR forbids. A succeeded poll is reported as detected; the
 * async ingestion pipeline remains the real path to `T11`.
 */
export const studioReconcileGenerationAttemptRequestSchema = z
  .object({
    tenantId: z.string().uuid(),
  })
  .strict();
export type StudioReconcileGenerationAttemptRequest = z.infer<typeof studioReconcileGenerationAttemptRequestSchema>;

export const studioReconcileOutcomeSchema = z.enum([
  'succeeded_detected',
  'failed_and_transitioned',
  'still_pending',
  'not_pending',
]);
export type StudioReconcileOutcome = z.infer<typeof studioReconcileOutcomeSchema>;

export const studioReconcileResponseSchema = z.object({
  outcome: studioReconcileOutcomeSchema,
  /** Present only when `outcome` was `not_pending` (attempt status at the time). */
  attemptStatus: z.string().nullable(),
});
export type StudioReconcileResponse = z.infer<typeof studioReconcileResponseSchema>;

/** `POST /studio/content-items/{id}/ingestion/retry` — T11c body (internal routes carry an explicit tenantId, api-contracts.md §4). */
export const studioIngestionRetryRequestSchema = z
  .object({
    tenantId: z.string().uuid(),
  })
  .strict();
export type StudioIngestionRetryRequest = z.infer<typeof studioIngestionRetryRequestSchema>;
