import { z } from 'zod';

/**
 * Request bodies for the resource sub-actions of `api-contracts.md` §3.2 —
 * each maps to exactly one state-machine transition (T05/T06/T15/T16). The
 * approve actions (T05/T15) take no body — the `Idempotency-Key` header is
 * the only input, per `api-contracts.md` §3.2's shown routes.
 */

export const rejectRequestSchema = z.object({
  reason: z.string().min(1),
});
export type RejectRequest = z.infer<typeof rejectRequestSchema>;

/**
 * `POST /studio/content-items/{id}/qa` — `api-contracts.md` §4 (T13/T14,
 * P12.02). "body: verdict* (pass|fail), findings? -- human verdict, always
 * required." Internal (Studio) routes accept an explicit `tenantId` rather
 * than deriving it from the caller's own session — `QA_REVIEWER` reviews
 * across tenants, unlike a portal actor.
 */
export const qaVerdictRequestSchema = z.object({
  tenantId: z.string().uuid(),
  verdict: z.enum(['pass', 'fail']),
  findings: z.record(z.unknown()).optional(),
});
export type QaVerdictRequest = z.infer<typeof qaVerdictRequestSchema>;

/** `POST /studio/content-items/{id}/qa-claim`, `POST /studio/content-items/{id}/qa-release` — ADR-0037 (P22.06 AC-6). */
export const qaClaimRequestSchema = z
  .object({
    tenantId: z.string().uuid(),
  })
  .strict();
export type QaClaimRequest = z.infer<typeof qaClaimRequestSchema>;

export const qaClaimStateSchema = z.object({
  claimedBy: z.string().uuid().nullable(),
  claimedAt: z.string().datetime({ offset: true }).nullable(),
});
export type QaClaimState = z.infer<typeof qaClaimStateSchema>;

/**
 * `POST /content-items/{id}/schedule` — `api-contracts.md` §3.3 (T17,
 * P13.05). "body: channelId*, scheduledFor*, mode".
 */
export const scheduleContentItemRequestSchema = z.object({
  channelId: z.string().uuid(),
  scheduledFor: z.string().datetime({ offset: true }),
  mode: z.enum(['auto', 'manual']).optional(),
});
export type ScheduleContentItemRequest = z.infer<typeof scheduleContentItemRequestSchema>;

/** `POST /studio/content-items/{id}/schedule` — ADR-0037 (P22.08), T17. Same body, explicit `tenantId` (api-contracts.md §4's own convention). */
export const studioScheduleContentItemRequestSchema = scheduleContentItemRequestSchema.extend({
  tenantId: z.string().uuid(),
});
export type StudioScheduleContentItemRequest = z.infer<typeof studioScheduleContentItemRequestSchema>;

/** `DELETE /studio/scheduled-publications/{id}?tenantId=` — ADR-0037 (P22.07/P22.08). */
export const studioCancelScheduleQuerySchema = z.object({
  tenantId: z.string().uuid(),
});
export type StudioCancelScheduleQuery = z.infer<typeof studioCancelScheduleQuerySchema>;

/** `PATCH /studio/scheduled-publications/{id}` — ADR-0037 (P22.08 AC-4): reschedule, drag-to-move semantics. */
export const studioRescheduleRequestSchema = z
  .object({
    tenantId: z.string().uuid(),
    scheduledFor: z.string().datetime({ offset: true }),
  })
  .strict();
export type StudioRescheduleRequest = z.infer<typeof studioRescheduleRequestSchema>;
