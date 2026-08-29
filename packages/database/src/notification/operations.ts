import { randomUUID } from 'node:crypto';
import { writeDomainEvent } from '../outbox';
import type { TenantTransaction } from '../tenant-context';

/**
 * `notification` operations (P16.06) — `database-schema.md` §3.7, ADR-0027.
 *
 * `createNotification` writes the `notification` row and the
 * `NotificationCreated` outbox event in the **same** transaction the
 * triggering state change already runs inside (ADR-0009's rule: application
 * code never publishes to a queue directly). `worker-social`'s
 * `notification-send` consumer (P16.06 AC-3) is the far side: it reads the
 * queued event, calls `NotificationProvider.send`, and updates this row's
 * `status`/`sent_at`/`attempts`.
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
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export type NotificationStatus = 'pending' | 'sent' | 'failed';

export interface NotificationRow {
  id: string;
  tenantId: string;
  kind: NotificationKind;
  recipientRef: string;
  payload: Record<string, unknown>;
  status: NotificationStatus;
  sentAt: Date | null;
  attempts: number;
  createdAt: Date;
}

interface NotificationRowDb {
  id: string;
  tenant_id: string;
  kind: NotificationKind;
  recipient_ref: string;
  payload: Record<string, unknown>;
  status: NotificationStatus;
  sent_at: Date | null;
  attempts: number;
  created_at: Date;
}

const mapRow = (r: NotificationRowDb): NotificationRow => ({
  id: r.id,
  tenantId: r.tenant_id,
  kind: r.kind,
  recipientRef: r.recipient_ref,
  payload: r.payload,
  status: r.status,
  sentAt: r.sent_at,
  attempts: r.attempts,
  createdAt: r.created_at,
});

export interface CreateNotificationInput {
  kind: NotificationKind;
  recipientRef: string;
  /** AC-5 — no secret, token or document text; the redaction layer is not the last line of defence. */
  payload: Record<string, unknown>;
  /** The triggering transition/job's own correlation id (observability.md §2) — never generated fresh here. */
  correlationId: string;
  causationId?: string | null;
}

/**
 * Inserts the notification row and its `NotificationCreated` outbox event
 * inside `tx`. `AC-1` — this is the single path every FR-NT01 trigger calls;
 * nothing constructs a `notification` row any other way.
 */
export async function createNotification(
  tx: TenantTransaction,
  input: CreateNotificationInput,
): Promise<NotificationRow> {
  const id = randomUUID();
  const result = await tx.client.query<NotificationRowDb>(
    `INSERT INTO notification (id, tenant_id, kind, recipient_ref, payload, status, attempts)
     VALUES ($1, $2, $3, $4, $5, 'pending', 0)
     RETURNING *`,
    [id, tx.tenantId, input.kind, input.recipientRef, JSON.stringify(input.payload)],
  );

  await writeDomainEvent(tx, {
    type: 'NotificationCreated',
    payload: { notificationId: id, kind: input.kind, recipientRef: input.recipientRef },
    correlationId: input.correlationId,
    causationId: input.causationId ?? null,
    schemaVersion: 1,
  });

  return mapRow(result.rows[0]!);
}

export async function listNotifications(
  tx: TenantTransaction,
  recipientRef: string,
  limit = 50,
): Promise<NotificationRow[]> {
  const result = await tx.client.query<NotificationRowDb>(
    `SELECT * FROM notification WHERE tenant_id = $1 AND recipient_ref = $2
     ORDER BY created_at DESC LIMIT $3`,
    [tx.tenantId, recipientRef, limit],
  );
  return result.rows.map(mapRow);
}

export async function markNotificationSent(tx: TenantTransaction, id: string): Promise<void> {
  await tx.client.query(
    `UPDATE notification SET status = 'sent', sent_at = now(), attempts = attempts + 1 WHERE id = $1 AND tenant_id = $2`,
    [id, tx.tenantId],
  );
}

export async function markNotificationFailed(tx: TenantTransaction, id: string): Promise<void> {
  await tx.client.query(
    `UPDATE notification SET status = 'failed', attempts = attempts + 1 WHERE id = $1 AND tenant_id = $2`,
    [id, tx.tenantId],
  );
}

export async function getNotification(tx: TenantTransaction, id: string): Promise<NotificationRow | null> {
  const result = await tx.client.query<NotificationRowDb>(
    'SELECT * FROM notification WHERE id = $1 AND tenant_id = $2',
    [id, tx.tenantId],
  );
  return result.rows[0] ? mapRow(result.rows[0]) : null;
}
