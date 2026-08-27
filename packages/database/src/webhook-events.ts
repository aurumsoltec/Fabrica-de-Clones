import { randomUUID } from 'node:crypto';
import type { TenantTransaction } from './tenant-context';

/**
 * Webhook intake persistence (P7.06).
 *
 * `provider-architecture.md` §8 step 2: "Persist raw event keyed by
 * (provider, provider_event_id) — unique index gives replay protection and
 * deduplication." `recordWebhookEvent` is that insert: `ON CONFLICT DO
 * NOTHING` makes a replay a no-op at the database, not an application check
 * (AC-2, EX-P7-02) — ADR-0030's "database constraints, not application
 * checks" applied to this surface's own key.
 */

export interface RecordWebhookEventInput {
  provider: string;
  providerEventId: string;
  signatureVerified: boolean;
  payload: unknown;
}

export interface RecordWebhookEventResult {
  id: string;
  /** True when this call's payload was the one persisted; false on replay. */
  isNew: boolean;
}

export async function recordWebhookEvent(
  tx: TenantTransaction,
  input: RecordWebhookEventInput,
): Promise<RecordWebhookEventResult> {
  const id = randomUUID();

  const inserted = await tx.client.query<{ id: string }>(
    `INSERT INTO webhook_event (id, provider, provider_event_id, signature_verified, payload)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (provider, provider_event_id) DO NOTHING
     RETURNING id`,
    [id, input.provider, input.providerEventId, input.signatureVerified, JSON.stringify(input.payload)],
  );

  if (inserted.rows[0]) {
    return { id: inserted.rows[0].id, isNew: true };
  }

  // A replay: the conflicting row already holds the canonical id.
  const existing = await tx.client.query<{ id: string }>(
    `SELECT id FROM webhook_event WHERE provider = $1 AND provider_event_id = $2`,
    [input.provider, input.providerEventId],
  );
  const row = existing.rows[0];
  if (!row) {
    // Unreachable in practice: ON CONFLICT just proved a row exists.
    throw new Error(
      `webhook_event row for (${input.provider}, ${input.providerEventId}) vanished after a conflict`,
    );
  }
  return { id: row.id, isNew: false };
}
