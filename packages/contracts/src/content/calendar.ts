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
export const studioCalendarQuerySchema = calendarQuerySchema.extend({
  tenantId: z.string().uuid(),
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
});
export type CalendarEntry = z.infer<typeof calendarEntrySchema>;

export const calendarResponseSchema = z.object({
  data: z.array(calendarEntrySchema),
});
export type CalendarResponse = z.infer<typeof calendarResponseSchema>;
