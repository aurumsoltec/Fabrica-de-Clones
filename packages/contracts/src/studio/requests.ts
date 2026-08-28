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

export const studioQueuesResponseSchema = z.object({
  data: z.array(studioQueueDepthSchema),
});
export type StudioQueuesResponse = z.infer<typeof studioQueuesResponseSchema>;

/** `POST /studio/content-items/{id}/ingestion/retry` — T11c body (internal routes carry an explicit tenantId, api-contracts.md §4). */
export const studioIngestionRetryRequestSchema = z
  .object({
    tenantId: z.string().uuid(),
  })
  .strict();
export type StudioIngestionRetryRequest = z.infer<typeof studioIngestionRetryRequestSchema>;
