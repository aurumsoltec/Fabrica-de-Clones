import type { VyraDatabase } from './pool';
import { PLATFORM_TENANT_ID, withTenant } from './tenant-context';

/**
 * Outbox relay (P7.02).
 *
 * ADR-0009: the relay is the only publisher. Application code never writes to
 * a queue directly (AC-3) — it writes a `domain_event` row (P7.01) inside its
 * own transaction, and the relay drains it independently, at least once.
 *
 * `SELECT ... FOR UPDATE SKIP LOCKED` is what makes two relay instances safe to
 * run concurrently: a row already claimed by one relay is invisible to the
 * other rather than double-published.
 */

/** The broker port. P7.03 supplies the SQS-backed implementation. */
export interface OutboxPublisher {
  publish(event: PublishableDomainEvent): Promise<void>;
}

export interface PublishableDomainEvent {
  id: string;
  tenantId: string | null;
  type: string;
  payload: unknown;
  occurredAt: Date;
  correlationId: string;
  causationId: string | null;
  schemaVersion: number;
  attempts: number;
}

export interface RelayRunOptions {
  /** Rows examined per call. The relay is invoked repeatedly (P7.07's cadence: 10s). */
  batchSize?: number;
}

export interface RelayRunResult {
  publishedCount: number;
  failedCount: number;
  /** Rows claimed by a concurrent relay in this pass. Not an error. */
  skippedCount: number;
  /**
   * Age of the oldest remaining unpublished row, in milliseconds, or `null`
   * when the outbox is fully drained (AC-4 — the P16.02 lag metric shape;
   * emission into a metrics sink is P16.02's own wiring).
   */
  lagMs: number | null;
}

const DEFAULT_BATCH_SIZE = 100;

interface DomainEventRow {
  id: string;
  tenant_id: string | null;
  type: string;
  payload: unknown;
  occurred_at: Date;
  correlation_id: string;
  causation_id: string | null;
  schema_version: number;
  attempts: number;
}

/**
 * Run one relay pass: publish every currently-unpublished row it can claim.
 *
 * AC-1 — rows are attempted in `(occurred_at, id)` order and marked published
 * only after `publisher.publish` resolves.
 *
 * AC-2 — a crash between a broker accepting the message and this function
 * marking it published leaves the row unpublished (the transaction never
 * committed the UPDATE): the next call redelivers it. This is why the port
 * contract requires downstream handlers to be idempotent rather than
 * promising exactly-once delivery here (ADR-0009).
 */
export async function runRelayOnce(
  db: VyraDatabase,
  publisher: OutboxPublisher,
  options: RelayRunOptions = {},
): Promise<RelayRunResult> {
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;

  const ids = await withTenant(
    db,
    { tenantId: PLATFORM_TENANT_ID, scope: 'platform' },
    async (tx) => {
      const result = await tx.client.query<{ id: string }>(
        `SELECT id FROM domain_event
           WHERE published_at IS NULL
           ORDER BY occurred_at ASC, id ASC
           LIMIT $1`,
        [batchSize],
      );
      return result.rows.map((row) => row.id);
    },
  );

  let publishedCount = 0;
  let failedCount = 0;
  let skippedCount = 0;

  for (const id of ids) {
    const outcome = await withTenant(
      db,
      { tenantId: PLATFORM_TENANT_ID, scope: 'platform' },
      async (tx): Promise<'published' | 'failed' | 'skipped'> => {
        const locked = await tx.client.query<DomainEventRow>(
          `SELECT id, tenant_id, type, payload, occurred_at, correlation_id,
                  causation_id, schema_version, attempts
             FROM domain_event
            WHERE id = $1 AND published_at IS NULL
            FOR UPDATE SKIP LOCKED`,
          [id],
        );
        const row = locked.rows[0];
        // Already published, or claimed by a concurrent relay this instant.
        if (!row) return 'skipped';

        const event: PublishableDomainEvent = {
          id: row.id,
          tenantId: row.tenant_id,
          type: row.type,
          payload: row.payload,
          occurredAt: row.occurred_at,
          correlationId: row.correlation_id,
          causationId: row.causation_id,
          schemaVersion: row.schema_version,
          attempts: row.attempts,
        };

        try {
          await publisher.publish(event);
        } catch {
          await tx.client.query(`UPDATE domain_event SET attempts = attempts + 1 WHERE id = $1`, [
            id,
          ]);
          return 'failed';
        }

        await tx.client.query(`UPDATE domain_event SET published_at = now() WHERE id = $1`, [id]);
        return 'published';
      },
    );

    if (outcome === 'published') publishedCount += 1;
    else if (outcome === 'failed') failedCount += 1;
    else skippedCount += 1;
  }

  const lagMs = await withTenant(
    db,
    { tenantId: PLATFORM_TENANT_ID, scope: 'platform' },
    async (tx) => {
      const result = await tx.client.query<{ ms: string | null }>(
        `SELECT EXTRACT(EPOCH FROM (now() - MIN(occurred_at))) * 1000 AS ms
           FROM domain_event WHERE published_at IS NULL`,
      );
      const value = result.rows[0]?.ms;
      return value === null || value === undefined ? null : Number(value);
    },
  );

  return { publishedCount, failedCount, skippedCount, lagMs };
}
