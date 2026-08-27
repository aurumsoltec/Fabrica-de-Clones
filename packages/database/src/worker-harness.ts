import type { SQSClient } from '@aws-sdk/client-sqs';
import type { PublishableDomainEvent } from './outbox-relay';
import type { VyraDatabase } from './pool';
import { deleteMessage, moveToDlq, receiveMessages } from './queue/messages';
import { withTenant, type TenantTransaction } from './tenant-context';

/**
 * Worker harness: queue consumption + tenant context (P7.04).
 *
 * `architecture.md` §5 layer 2 requires every request AND job to open its
 * transaction with the tenant setting applied — P2.06 built `withTenant`;
 * this is what makes a queued job use it exactly as an HTTP request does
 * (AC-1, EX-P7-05).
 *
 * This lives in `packages/database` rather than duplicated per worker app
 * because it is the one place in the fixed seven-package graph
 * (`architecture.md` §2.2) that may depend on both the queue helpers (P7.03)
 * and `TenantContext` (P2.06) — `packages/database`'s declared dependency is
 * `contracts` only, so this module deliberately does not import
 * `@vyra/observability`: correlation-context binding (AC-3) is the caller's
 * job, using the `correlationId`/`causationId` already carried on the event
 * this module hands back. The process shell (config load, logger, signal
 * handling, graceful drain) stays in each app's `runtime.ts`, which already
 * does not vary between apps and does not need the database.
 */

/** Recorded as the DLQ `errorClass` when a message carries no tenant id (AC-2). */
export const MISSING_TENANT_CONTEXT = 'MissingTenantContext';

/** A job handler. Always invoked inside the tenant transaction P2.06 opened (AC-1). */
export type JobHandler = (event: PublishableDomainEvent, tx: TenantTransaction) => Promise<void>;

export type ConsumeOutcome =
  | { outcome: 'empty' }
  | { outcome: 'rejected'; reason: typeof MISSING_TENANT_CONTEXT; raw: unknown }
  | { outcome: 'processed'; event: PublishableDomainEvent }
  | { outcome: 'failed'; event: PublishableDomainEvent; error: unknown };

export interface ConsumeOnceOptions {
  db: VyraDatabase;
  client: SQSClient;
  queueUrl: string;
  dlqUrl: string;
  handler: JobHandler;
  waitTimeSeconds?: number;
}

/** A message body's `tenantId`, or `null` when the envelope carries none. */
function extractTenantId(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const tenantId = (body as Record<string, unknown>).tenantId;
  return typeof tenantId === 'string' && tenantId.length > 0 ? tenantId : null;
}

/**
 * Consume and dispatch exactly one message.
 *
 * AC-1 — there is no code path here that invokes `handler` outside
 * `withTenant`.
 *
 * AC-2 — a message with no tenant id (or `tenantId: null`, a platform event —
 * job business logic never runs at platform scope) is rejected: moved
 * straight to the DLQ with `MissingTenantContext` recorded, `handler` never
 * called. It is never processed with an unset GUC.
 *
 * A handler that throws leaves the message on the queue (not deleted), so the
 * P7.03 retry/backoff/DLQ machinery governs redelivery exactly as it would
 * for any other queue consumer.
 */
export async function consumeOnce(options: ConsumeOnceOptions): Promise<ConsumeOutcome> {
  const [message] = await receiveMessages(options.client, options.queueUrl, {
    waitTimeSeconds: options.waitTimeSeconds ?? 0,
  });
  if (!message) return { outcome: 'empty' };

  const tenantId = extractTenantId(message.body);
  if (tenantId === null) {
    await moveToDlq(options.client, {
      sourceQueueUrl: options.queueUrl,
      dlqUrl: options.dlqUrl,
      receiptHandle: message.receiptHandle,
      body: message.body,
      errorClass: MISSING_TENANT_CONTEXT,
    });
    return { outcome: 'rejected', reason: MISSING_TENANT_CONTEXT, raw: message.body };
  }

  // Validated above: this envelope is a PublishableDomainEvent-shaped body
  // with a real tenantId (P7.02's relay is the only producer of this shape).
  const event = message.body as PublishableDomainEvent;

  try {
    await withTenant(options.db, { tenantId }, (tx) => options.handler(event, tx));
  } catch (error) {
    return { outcome: 'failed', event, error };
  }

  await deleteMessage(options.client, options.queueUrl, message.receiptHandle);
  return { outcome: 'processed', event };
}
