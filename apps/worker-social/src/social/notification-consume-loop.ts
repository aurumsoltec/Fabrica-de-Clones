import { consumeOnce, type ConsumeOnceOptions, type JobHandler, type VyraDatabase } from '@vyra/database';
import { withCorrelation, type Logger } from '@vyra/observability';

/**
 * The `notification-send` consume loop (P16.06 AC-3) — the same shape as
 * `apps/worker-ai/src/knowledge/consume-loop.ts` (P9's "first real wiring of
 * `consumeOnce`" doc comment applies here identically, one epic later, for
 * this queue): a thin loop repeating `consumeOnce` while the process accepts
 * work, using SQS long polling so an empty queue does not busy-loop.
 */

type SQSClient = ConsumeOnceOptions['client'];

export interface WorkerLike {
  accepting: () => boolean;
  beginWork: () => void;
  endWork: () => void;
}

export interface StartNotificationConsumeLoopOptions {
  worker: WorkerLike;
  db: VyraDatabase;
  sqsClient: SQSClient;
  queueUrl: string;
  dlqUrl: string;
  handler: JobHandler;
  logger: Logger;
  waitTimeSeconds?: number;
}

/** Runs until the worker stops accepting work. Returns the settled loop for tests to await. */
export async function runNotificationConsumeLoop(options: StartNotificationConsumeLoopOptions): Promise<void> {
  while (options.worker.accepting()) {
    try {
      options.worker.beginWork();
    } catch {
      break; // draining began between the check and here — stop cleanly.
    }

    // P16.07 AC-5 — the handler runs inside the event's own correlation
    // context, closing the same HTTP → outbox → queue → worker chain
    // `worker-ai`'s knowledge-ingest loop already closes.
    const correlatedHandler: JobHandler = (event, tx) =>
      withCorrelation({ correlationId: event.correlationId, causationId: event.causationId ?? undefined }, () =>
        options.handler(event, tx),
      );

    try {
      const outcome = await consumeOnce({
        db: options.db,
        client: options.sqsClient,
        queueUrl: options.queueUrl,
        dlqUrl: options.dlqUrl,
        handler: correlatedHandler,
        waitTimeSeconds: options.waitTimeSeconds ?? 5,
      });
      if (outcome.outcome === 'failed') {
        withCorrelation({ correlationId: outcome.event.correlationId, causationId: outcome.event.causationId ?? undefined }, () => {
          options.logger.warn('notification-send job failed; left for redelivery', {
            eventId: outcome.event.id,
            eventType: outcome.event.type,
          });
        });
      } else if (outcome.outcome === 'rejected') {
        options.logger.warn('notification-send message rejected', { reason: outcome.reason });
      }
    } catch (error) {
      options.logger.error('notification-send consume loop error', {
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      options.worker.endWork();
    }
  }
}

/** Fire-and-forget wiring for `main.ts`; errors are already logged inside the loop. */
export function startNotificationConsumeLoop(options: StartNotificationConsumeLoopOptions): void {
  void runNotificationConsumeLoop(options);
}
