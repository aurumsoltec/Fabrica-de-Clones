import { consumeOnce, type ConsumeOnceOptions, type JobHandler, type VyraDatabase } from '@vyra/database';
import { withCorrelation, type Logger } from '@vyra/observability';

/**
 * `consumeOnce`'s own SQS client type, borrowed rather than importing
 * `@aws-sdk/client-sqs` directly here — the SDK dependency already lives in
 * `packages/database` (P7.03), and this module only ever forwards the client
 * through, never calls the SDK itself.
 */
type SQSClient = ConsumeOnceOptions['client'];

/**
 * The `knowledge-ingest` consume loop (P9.01 AC-4, P9.02 AC-4) — the first
 * real wiring of `P7.04`'s `consumeOnce` into a worker's `main.ts` (its own
 * doc comment: "arrives with the epic that supplies the first real
 * handler").
 *
 * A thin loop deliberately: tenant context, retry/DLQ policy and the actual
 * ingestion work all already exist in `consumeOnce` and `pipeline.ts`. This
 * only repeats the call while the process is accepting work, using SQS long
 * polling (`waitTimeSeconds`) so an empty queue does not busy-loop.
 */

export interface WorkerLike {
  accepting: () => boolean;
  beginWork: () => void;
  endWork: () => void;
}

export interface StartConsumeLoopOptions {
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
export async function runConsumeLoop(options: StartConsumeLoopOptions): Promise<void> {
  while (options.worker.accepting()) {
    try {
      options.worker.beginWork();
    } catch {
      break; // draining began between the check and here — stop cleanly.
    }

    // P16.07 AC-5 / observability.md §2 — `correlationId` propagates HTTP →
    // outbox → SQS → worker; `consumeOnce` deliberately leaves this binding
    // to its caller (`worker-harness.ts`'s own doc comment), so it happens
    // here, wrapping the handler in the event's own correlation context
    // before `consumeOnce` invokes it. `causationId` links the job back to
    // the event that caused it, closing the traceability chain a published
    // video must support (publication → ... → knowledge chunks).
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
          options.logger.warn('knowledge-ingest job failed; left for redelivery', {
            eventId: outcome.event.id,
            eventType: outcome.event.type,
          });
        });
      } else if (outcome.outcome === 'rejected') {
        options.logger.warn('knowledge-ingest message rejected', { reason: outcome.reason });
      }
    } catch (error) {
      options.logger.error('knowledge-ingest consume loop error', {
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      options.worker.endWork();
    }
  }
}

/** Fire-and-forget wiring for `main.ts`; errors are already logged inside the loop. */
export function startConsumeLoop(options: StartConsumeLoopOptions): void {
  void runConsumeLoop(options);
}
