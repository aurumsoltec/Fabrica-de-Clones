import type { PoolClient } from 'pg';

/**
 * FF-24 — "Every webhook is idempotent and signature-gated" (P7.08).
 *
 * This is the live-schema half: the `(provider, provider_event_id)` unique
 * index actually exists (AC-2's DB-enforcement claim, mirroring FF-01's own
 * split between a structural check and a live-schema one). The static half —
 * every manifested route calls a signature verifier before it persists
 * anything, and persists only through the dedup mechanism (AC-1, AC-2) — is
 * `scripts/fitness/lib/webhook-route-structure.mjs`, run without a database
 * by `pnpm fitness` (AC-3), the same way FF-04 and FF-22 are.
 */

export interface Ff24Violation {
  rule: 'missing-unique-index';
  message: string;
}

export async function checkWebhookEventUniqueIndex(client: PoolClient): Promise<Ff24Violation[]> {
  // Column names, not just "any unique constraint exists": a table's own
  // primary key (on `id`) is also contype IN ('u','p') and would otherwise
  // make this pass even after the *replay-protection* constraint is dropped.
  const result = await client.query<{ conname: string }>(
    `SELECT con.conname
       FROM pg_constraint con
       WHERE con.conrelid = 'webhook_event'::regclass
         AND con.contype IN ('u', 'p')
         AND (
           SELECT array_agg(attname::text ORDER BY attname)
             FROM pg_attribute
            WHERE attrelid = con.conrelid AND attnum = ANY(con.conkey)
         ) = ARRAY['provider', 'provider_event_id']`,
  );
  if (result.rows.length === 0) {
    return [
      {
        rule: 'missing-unique-index',
        message:
          'webhook_event has no unique constraint — provider_event_id replay is not database-enforced',
      },
    ];
  }
  return [];
}
