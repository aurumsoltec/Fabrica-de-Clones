import { z } from 'zod';
import { contentItemStateSchema } from '../content/content-item';
import { cursorPaginationQuerySchema } from '../http/pagination';
import { digitalTwinStatusSchema } from '../governance/digital-twin';
import { voiceCloneKindSchema, voiceCloneStatusSchema, voiceVerificationStateSchema } from '../governance/voice-clone';
import { identityElementSchema } from '../governance/digital-identity';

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
  /** ADR-0037 (P22.06 AC-6) — `null` when unclaimed; queue claiming is exclusive and audited. */
  claimedBy: z.string().uuid().nullable(),
  claimedAt: z.string().datetime({ offset: true }).nullable(),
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

/**
 * `GET /studio/generation-jobs` — ADR-0037 (P22.05). Cross-tenant projection
 * over `content_item`'s in-flight/blocked/failed state family — the same
 * `queues()`-style fold, at row grain instead of aggregate-count grain.
 *
 * `legalActions` is computed **server-side**, here, from `state` +
 * `blockedReasonCode` against the transition table — never inferred by the
 * screen (AE3, FF-32, G-5). `'retry_ingestion'` is the *only* action a
 * `BLOCKED`/`ingestion_failed` row may ever carry: there is no code path
 * that puts `'reconcile'` or any render-creating action into this array for
 * that reason, which is exactly what the no-rerender assertion checks.
 */
export const STUDIO_GENERATION_JOB_STATES = [
  'VOICE_GENERATION', 'RENDER_QUEUED', 'RENDERING', 'INGESTING', 'QA', 'BLOCKED', 'FAILED',
] as const;
export type StudioGenerationJobState = (typeof STUDIO_GENERATION_JOB_STATES)[number];

export const studioGenerationJobLegalActionSchema = z.enum(['retry_ingestion', 'requeue']);
export type StudioGenerationJobLegalAction = z.infer<typeof studioGenerationJobLegalActionSchema>;

export const studioGenerationJobSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  state: z.enum(STUDIO_GENERATION_JOB_STATES),
  blockedReasonCode: z.string().nullable(),
  stateEnteredAt: z.string().datetime({ offset: true }),
  legalActions: z.array(studioGenerationJobLegalActionSchema),
});
export type StudioGenerationJob = z.infer<typeof studioGenerationJobSchema>;

export const studioGenerationJobsResponseSchema = z.object({
  data: z.array(studioGenerationJobSchema),
});
export type StudioGenerationJobsResponse = z.infer<typeof studioGenerationJobsResponseSchema>;

/** `GET /studio/content-requests?tenantId=` — ADR-0037 (P22.09). Same read/shape as `GET /content-requests`, explicit `tenantId`. */
export const studioListContentRequestsQuerySchema = cursorPaginationQuerySchema.extend({
  tenantId: z.string().uuid(),
});
export type StudioListContentRequestsQuery = z.infer<typeof studioListContentRequestsQuerySchema>;

/** ADR-0037 — the bare `?tenantId=` shape shared by every Studio list route that takes no other filter (`digital-twins`, `voice-clones`). */
export const studioTenantScopeQuerySchema = z.object({
  tenantId: z.string().uuid(),
});
export type StudioTenantScopeQuery = z.infer<typeof studioTenantScopeQuerySchema>;

/** ADR-0037 (P22.09 AC-4) — the twin/voice screens' shared capability-list shape, read from the stored `provider_capability_snapshot` (never re-resolved live). */
export const studioCapabilitySchema = z.object({
  name: z.string(),
  supported: z.boolean(),
});
export type StudioCapability = z.infer<typeof studioCapabilitySchema>;

/** `GET /studio/digital-twins?tenantId=` — ADR-0037 (P22.09). Thin projection over `digital_twin`. */
export const studioDigitalTwinViewSchema = z.object({
  id: z.string().uuid(),
  status: digitalTwinStatusSchema,
  engine: z.string(),
  consentId: z.string().uuid(),
  createdAt: z.string().datetime({ offset: true }),
  /** AC-4's "capability list" — `null` before activation (no snapshot yet). */
  capabilities: z.array(studioCapabilitySchema).nullable(),
  revocationPropagationState: z.enum(['pending', 'succeeded', 'failed']).nullable(),
});
export type StudioDigitalTwinView = z.infer<typeof studioDigitalTwinViewSchema>;

export const studioDigitalTwinsResponseSchema = z.object({
  data: z.array(studioDigitalTwinViewSchema),
});
export type StudioDigitalTwinsResponse = z.infer<typeof studioDigitalTwinsResponseSchema>;

/** `GET /studio/voice-clones?tenantId=` — ADR-0037 (P22.09). Thin projection over `voice_clone`. */
export const studioVoiceCloneViewSchema = z.object({
  id: z.string().uuid(),
  kind: voiceCloneKindSchema,
  status: voiceCloneStatusSchema,
  verificationState: voiceVerificationStateSchema,
  consentId: z.string().uuid(),
  createdAt: z.string().datetime({ offset: true }),
});
export type StudioVoiceCloneView = z.infer<typeof studioVoiceCloneViewSchema>;

export const studioVoiceClonesResponseSchema = z.object({
  data: z.array(studioVoiceCloneViewSchema),
});
export type StudioVoiceClonesResponse = z.infer<typeof studioVoiceClonesResponseSchema>;

/**
 * `GET /studio/queues/{queue}/dlq` — ADR-0037 (P22.05 AC-5). A safe,
 * redacted per-message read: `bodyRedacted: true` on every row states the
 * omission of the raw message body explicitly, never silently.
 */
export const STUDIO_QUEUE_NAMES = [
  'knowledge-ingest', 'content-generate', 'voice-synthesize', 'video-render',
  'media-ingest', 'publish', 'metrics-collect', 'webhook-process', 'notification-send',
] as const;
export const studioQueueNameSchema = z.enum(STUDIO_QUEUE_NAMES);
export type StudioQueueName = z.infer<typeof studioQueueNameSchema>;

export const studioDlqMessageSchema = z.object({
  receiveCount: z.number().int().nonnegative(),
  ageMs: z.number().int().nonnegative().nullable(),
  errorClass: z.string().nullable(),
  correlationId: z.string().nullable(),
  bodyRedacted: z.literal(true),
});
export type StudioDlqMessage = z.infer<typeof studioDlqMessageSchema>;

export const studioDlqMessagesResponseSchema = z.discriminatedUnion('available', [
  z.object({ available: z.literal(true), data: z.array(studioDlqMessageSchema) }),
  z.object({ available: z.literal(false), reason: z.string() }),
]);
export type StudioDlqMessagesResponse = z.infer<typeof studioDlqMessagesResponseSchema>;

/**
 * `GET /studio/unscheduled-items` — ADR-0037 (P22.08 AC-5). The
 * cross-tenant `READY` fold `generationJobs()`'s own pattern already
 * established, at the one state the bulk-scheduling rail needs — a
 * thin projection, not a new entity.
 */
export const studioUnscheduledItemSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  campaignId: z.string().uuid().nullable(),
  stateEnteredAt: z.string().datetime({ offset: true }),
});
export type StudioUnscheduledItem = z.infer<typeof studioUnscheduledItemSchema>;

export const studioUnscheduledItemsResponseSchema = z.object({
  data: z.array(studioUnscheduledItemSchema),
});
export type StudioUnscheduledItemsResponse = z.infer<typeof studioUnscheduledItemsResponseSchema>;

/**
 * `GET /studio/identity-versions?tenantId=` — ADR-0037 (P22.09 AC-4). The
 * twin/voice screens' shared identity version timeline — full history
 * (active and superseded) across all five `IDENTITY_ELEMENTS`. `payload` is
 * deliberately not carried here: it is "opaque to the module that stores
 * it" (`digital-identity.ts`'s own note) and this is a structural timeline,
 * not a payload inspector.
 */
export const studioIdentityVersionSchema = z.object({
  id: z.string().uuid(),
  element: identityElementSchema,
  versionNumber: z.number().int().positive(),
  activeFrom: z.string().datetime({ offset: true }),
  activeTo: z.string().datetime({ offset: true }).nullable(),
});
export type StudioIdentityVersion = z.infer<typeof studioIdentityVersionSchema>;

export const studioIdentityVersionsResponseSchema = z.object({
  data: z.array(studioIdentityVersionSchema),
});
export type StudioIdentityVersionsResponse = z.infer<typeof studioIdentityVersionsResponseSchema>;

/** `GET /studio/tenants` already carries `id/name/slug/status` — the shared `Set as scope` action target (`P22.01`, `P22.09` AC-1) reuses `studioTenantViewSchema` above rather than a second client shape. */
