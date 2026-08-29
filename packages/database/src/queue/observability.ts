import { GetQueueUrlCommand, type SQSClient } from '@aws-sdk/client-sqs';
import { dlqNameFor, type QueueName } from './config';
import { getQueueAttributes, queueAgeMs, receiveMessages } from './messages';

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
  /** `observability.md` §3's "oldest-message age" — `null` when the queue is empty (P16.01 AC-1). */
  oldestMessageAgeMs: number | null;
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
    const oldestMessageAgeMs = await queueAgeMs(client, queueUrl);
    return {
      queue,
      available: true,
      depth: Number(attrs.ApproximateNumberOfMessages ?? '0'),
      inFlight: Number(attrs.ApproximateNumberOfMessagesNotVisible ?? '0'),
      dlqDepth: dlqAttrs ? Number(dlqAttrs.ApproximateNumberOfMessages ?? '0') : 0,
      oldestMessageAgeMs,
    };
  } catch (error) {
    return { queue, available: false, reason: error instanceof Error ? error.message : 'SQS request failed' };
  }
}

export async function getAllQueueDepthMetrics(client: SQSClient, queues: readonly QueueName[]): Promise<QueueDepthResult[]> {
  return Promise.all(queues.map((q) => getQueueDepthMetrics(client, q)));
}

/**
 * ADR-0037 (P22.05 AC-5) — a safe, redacted DLQ message-level read: only the
 * SQS-provided envelope metadata (age, delivery attempts, the `errorClass`
 * message attribute `moveToDlq` itself always sets) and, when the message
 * body is a JSON object carrying a `correlationId` field (this codebase's
 * own envelope convention), that one field alone. The rest of the body is
 * never returned — `bodyRedacted: true` states the omission rather than
 * silently leaving it out. `VisibilityTimeout: 0` (an explicit peek) so
 * inspecting the DLQ never delays a later real redrive.
 */
export interface DlqMessageSummary {
  receiveCount: number;
  ageMs: number | null;
  errorClass: string | null;
  correlationId: string | null;
  bodyRedacted: true;
}

export type DlqPeekResult =
  | { available: true; messages: DlqMessageSummary[] }
  | { available: false; reason: string };

export async function peekDlqMessages(client: SQSClient, queue: QueueName, maxMessages = 10): Promise<DlqPeekResult> {
  const dlqUrl = await resolveQueueUrl(client, dlqNameFor(queue));
  if (!dlqUrl) return { available: false, reason: 'DLQ not provisioned' };

  try {
    const messages = await receiveMessages(client, dlqUrl, { maxMessages, visibilityTimeoutSeconds: 0 });
    return {
      available: true,
      messages: messages.map((m) => ({
        receiveCount: m.approximateReceiveCount,
        ageMs: m.sentTimestamp ? Date.now() - m.sentTimestamp : null,
        errorClass: m.errorClass,
        correlationId:
          m.body && typeof m.body === 'object' && 'correlationId' in m.body && typeof (m.body as { correlationId: unknown }).correlationId === 'string'
            ? (m.body as { correlationId: string }).correlationId
            : null,
        bodyRedacted: true,
      })),
    };
  } catch (error) {
    return { available: false, reason: error instanceof Error ? error.message : 'SQS request failed' };
  }
}
