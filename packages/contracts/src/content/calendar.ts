import { z } from 'zod';

/**
 * `GET /calendar?from=&to=` — `api-contracts.md` §3.3, P13.01 AC-2.
 *
 * FR-CA01: "channel, date, time, campaign, status, automatic/manual
 * publication and external post id" — every field this schema carries.
 * AC-4 — no `tenantId` here: the range query derives tenant from the
 * session (`api-contracts.md` §1's tenant-scoping rule), same as every
 * other client-facing route.
 */
export const calendarQuerySchema = z.object({
  from: z.string().datetime({ offset: true }),
  to: z.string().datetime({ offset: true }),
});
export type CalendarQuery = z.infer<typeof calendarQuerySchema>;

/**
 * `GET /studio/calendar?tenantId=&from=&to=` — ADR-0036 (P15.16). Same shape
 * and same `CalendarService.listInRange` as the Portal route above; the only
 * difference is the explicit `tenantId` a Studio operator names (`api-
 * contracts.md` §4's convention for every other cross-tenant Studio route),
 * never one inferred from the operator's own session (an internal actor has
 * none).
 */
/**
 * ADR-0037 (P22.07/P22.08) — `tenantId` is now optional: present, the read
 * stays exactly what `ADR-0036` built (one tenant); absent, it folds
 * cross-tenant the same "one already-authorized per-tenant query per known
 * tenant" way `studio-ops.controller.ts`'s `queues()` does, per
 * `VYRA_PRODUCT_EXPERIENCE.md` §32.0's Distribution-is-cross-tenant-by-
 * default rule.
 */
export const studioCalendarQuerySchema = calendarQuerySchema.extend({
  tenantId: z.string().uuid().optional(),
});
export type StudioCalendarQuery = z.infer<typeof studioCalendarQuerySchema>;

export const calendarEntrySchema = z.object({
  id: z.string().uuid(),
  contentItemId: z.string().uuid(),
  channelId: z.string().uuid(),
  platform: z.enum(['instagram', 'facebook', 'tiktok']),
  campaignId: z.string().uuid().nullable(),
  scheduledFor: z.string().datetime({ offset: true }),
  status: z.enum(['scheduled', 'publishing', 'published', 'failed', 'cancelled']),
  mode: z.enum(['auto', 'manual']),
  externalPostId: z.string().nullable(),
  /** ADR-0037 (P22.07 AC-3) — an existing, previously unselected `scheduled_publication` column; null except for `status: 'failed'`. */
  lastErrorClass: z.string().nullable(),
});
export type CalendarEntry = z.infer<typeof calendarEntrySchema>;

export const calendarResponseSchema = z.object({
  data: z.array(calendarEntrySchema),
});
export type CalendarResponse = z.infer<typeof calendarResponseSchema>;

/** ADR-0037 — the cross-tenant fold's own entry shape: `CalendarEntry` plus the owning tenant, since `GET /calendar`'s single-tenant shape has nowhere to put it. */
export const studioCalendarEntrySchema = calendarEntrySchema.extend({
  tenantId: z.string().uuid(),
});
export type StudioCalendarEntry = z.infer<typeof studioCalendarEntrySchema>;

export const studioCalendarResponseSchema = z.object({
  data: z.array(studioCalendarEntrySchema),
});
export type StudioCalendarResponse = z.infer<typeof studioCalendarResponseSchema>;
