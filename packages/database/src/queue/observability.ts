import { GetQueueUrlCommand, type SQSClient } from '@aws-sdk/client-sqs';
import { dlqNameFor, type QueueName } from './config';
import { getQueueAttributes } from './messages';

/**
 * Read-only queue depth/in-flight/DLQ-depth (ADR-0036, P15.13 dependency
 * closure, `observability.md` §3's four named queue metrics).
 *
 * Deliberately never creates a queue (unlike `topology.ts`'s `ensureQueue`,
 * a test/dev bootstrap convenience) — provisioning the real per-environment
 * queues is `P17.06`, not yet built, so a production queue may genuinely
 * not exist yet. `unavailable` (never a fabricated `0`) is the correct
 * answer in that case, the same "null + reason, never invented" rule
 * `provider_operational_snapshot` (P15.18) applies.
 */

async function resolveQueueUrl(client: SQSClient, name: string): Promise<string | null> {
  try {
    const result = await client.send(new GetQueueUrlCommand({ QueueName: name }));
    return result.QueueUrl ?? null;
  } catch {
    return null;
  }
}

export interface QueueDepthMetrics {
  queue: QueueName;
  available: true;
  depth: number;
  inFlight: number;
  dlqDepth: number;
}

export interface QueueDepthUnavailable {
  queue: QueueName;
  available: false;
  reason: string;
}

export type QueueDepthResult = QueueDepthMetrics | QueueDepthUnavailable;

/** One queue's live SQS attributes, or `unavailable` with a reason — never a fabricated number. */
export async function getQueueDepthMetrics(client: SQSClient, queue: QueueName): Promise<QueueDepthResult> {
  const queueUrl = await resolveQueueUrl(client, queue);
  if (!queueUrl) {
    return { queue, available: false, reason: 'queue not provisioned' };
  }
  const dlqUrl = await resolveQueueUrl(client, dlqNameFor(queue));

  try {
    const attrs = await getQueueAttributes(client, queueUrl, [
      'ApproximateNumberOfMessages',
      'ApproximateNumberOfMessagesNotVisible',
    ]);
    const dlqAttrs = dlqUrl
      ? await getQueueAttributes(client, dlqUrl, ['ApproximateNumberOfMessages'])
      : null;
    return {
      queue,
      available: true,
      depth: Number(attrs.ApproximateNumberOfMessages ?? '0'),
      inFlight: Number(attrs.ApproximateNumberOfMessagesNotVisible ?? '0'),
      dlqDepth: dlqAttrs ? Number(dlqAttrs.ApproximateNumberOfMessages ?? '0') : 0,
    };
  } catch (error) {
    return { queue, available: false, reason: error instanceof Error ? error.message : 'SQS request failed' };
  }
}

export async function getAllQueueDepthMetrics(client: SQSClient, queues: readonly QueueName[]): Promise<QueueDepthResult[]> {
  return Promise.all(queues.map((q) => getQueueDepthMetrics(client, q)));
}
