import { z } from 'zod';
import { cursorPageSchema } from '../http/pagination';

/**
 * In-app notifications (P16.06, ADR-0027) — `database-schema.md` §3.7's
 * `notification` table, OQ-P16-02's additive `v1` read route.
 *
 * `NOTIFICATION_KINDS` is FR-NT01 verbatim, mirroring
 * `packages/database/src/notification/operations.ts`'s own catalog — kept
 * as a second, independent literal here rather than imported, because
 * `packages/contracts` performs no I/O and may not depend on
 * `packages/database` (`architecture.md` §2.2).
 */
export const NOTIFICATION_KINDS = [
  'script_awaiting_approval',
  'video_awaiting_approval',
  'generation_failed',
  'content_published',
  'low_provider_balance',
  'social_integration_expiring',
  'voice_clone_ready',
  'digital_twin_active',
] as const;
export const notificationKindSchema = z.enum(NOTIFICATION_KINDS);
export type NotificationKind = z.infer<typeof notificationKindSchema>;

/**
 * Delivery status only — `database-schema.md` §3.7 has no read-tracking
 * column, so this route reports whether `notification-send` dispatched the
 * row, never a client-facing "read" state (no such column exists to back it).
 */
export const NOTIFICATION_STATUSES = ['pending', 'sent', 'failed'] as const;
export const notificationStatusSchema = z.enum(NOTIFICATION_STATUSES);
export type NotificationStatus = z.infer<typeof notificationStatusSchema>;

export const notificationViewSchema = z.object({
  id: z.string().uuid(),
  kind: notificationKindSchema,
  payload: z.record(z.string(), z.unknown()),
  status: notificationStatusSchema,
  sentAt: z.string().nullable(),
  createdAt: z.string(),
});
export type NotificationView = z.infer<typeof notificationViewSchema>;

export const notificationListResponseSchema = cursorPageSchema(notificationViewSchema);
export type NotificationListResponse = z.infer<typeof notificationListResponseSchema>;
