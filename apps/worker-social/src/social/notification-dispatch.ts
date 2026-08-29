import { getNotification, markNotificationSent, type JobHandler } from '@vyra/database';
import type { NotificationProvider } from '@vyra/providers';

/**
 * The `notification-send` queue handler (P16.06 AC-1, AC-3).
 *
 * Consumes the `NotificationCreated` event `createNotification` wrote
 * (`packages/database/src/notification/operations.ts`), calls
 * `NotificationProvider.send`, and records the outcome. Retry/DLQ behaviour
 * is `consumeOnce`'s own (identical to every other queue, AC-3): this
 * handler throwing leaves the message for redelivery; it never retries
 * internally.
 *
 * MVP ships in-app only (ADR-0027) — there is no live vendor for any
 * channel yet, in-app included, so this resolves the mock unconditionally,
 * the same way every other not-yet-implemented adapter in this codebase
 * does until its epic ships a real one.
 */
export function createNotificationDispatchHandler(provider: NotificationProvider): JobHandler {
  return async (event, tx) => {
    if (event.type !== 'NotificationCreated') return;

    const payload = event.payload as { notificationId?: unknown };
    const notificationId = typeof payload.notificationId === 'string' ? payload.notificationId : null;
    if (!notificationId) return;

    const row = await getNotification(tx, notificationId);
    if (!row || row.status !== 'pending') return; // already dispatched, or not this tenant's — idempotent no-op.

    // A thrown error rolls back this whole transaction (`withTenant`'s own
    // guarantee) — including any status write attempted here — and leaves
    // the message for `consumeOnce`'s redelivery/DLQ machinery, identical to
    // every other queue (AC-3). The row is therefore left `pending` on a
    // retryable failure by construction, not by an extra branch: nothing
    // commits until `send` actually succeeds. A message that exhausts its
    // retry budget and reaches the DLQ is an operational condition the DLQ
    // redrive runbook (P16.03) covers, not a status this handler can record.
    await provider.send({
      channel: 'in_app',
      recipient: row.recipientRef,
      templateId: row.kind,
      variables: stringifyPayload(row.payload),
      idempotencyKey: row.id,
    });
    await markNotificationSent(tx, row.id);
  };
}

/** `NotificationRequest.variables` is `Record<string, string>` — the stored payload's values are coerced, never re-shaped. */
function stringifyPayload(payload: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(payload)) {
    out[key] = typeof value === 'string' ? value : JSON.stringify(value);
  }
  return out;
}
