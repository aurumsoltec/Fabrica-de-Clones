import {
  CreateQueueCommand,
  GetQueueAttributesCommand,
  GetQueueUrlCommand,
  SetQueueAttributesCommand,
  type SQSClient,
} from '@aws-sdk/client-sqs';
import { dlqNameFor, QUEUE_NAMES, type QueueName, type QueueSettings } from './config';

/**
 * Queue + DLQ topology (P7.03 AC-1, AC-2).
 *
 * This module creates and resolves queues for **tests and local development
 * only** — provisioning the real per-environment AWS resources is `P17.06`
 * (story "Out of scope"), which also reconciles against this same
 * configuration and the `P1.09` worker manifests.
 *
 * One DLQ per queue (AC-1): no queue is shared as a DLQ target, so a poisoned
 * message on one flow can never block another queue's redrive.
 */

export interface QueueUrls {
  queueUrl: string;
  dlqUrl: string;
}

async function ensureQueue(client: SQSClient, name: string): Promise<string> {
  try {
    const existing = await client.send(new GetQueueUrlCommand({ QueueName: name }));
    if (existing.QueueUrl) return existing.QueueUrl;
  } catch {
    // Does not exist yet — created below.
  }
  const created = await client.send(new CreateQueueCommand({ QueueName: name }));
  if (!created.QueueUrl) throw new Error(`SQS did not return a URL for queue "${name}"`);
  return created.QueueUrl;
}

async function queueArn(client: SQSClient, queueUrl: string): Promise<string> {
  const attrs = await client.send(
    new GetQueueAttributesCommand({ QueueUrl: queueUrl, AttributeNames: ['QueueArn'] }),
  );
  const arn = attrs.Attributes?.QueueArn;
  if (!arn) throw new Error(`queue at ${queueUrl} has no ARN`);
  return arn;
}

/**
 * Idempotently ensure one queue and its DLQ exist, wired with a redrive
 * policy (AC-2 visibility timeout, AC-1/AC-3 the DLQ backstop).
 *
 * The redrive policy is a defensive backstop: the worker harness (P7.04) and
 * queue helpers (`messages.ts`) explicitly move a message to the DLQ with its
 * error class recorded (AC-3) well before `maxReceiveCount` is reached for a
 * non-retryable error class, so native redrive firing is the degraded case,
 * not the primary path.
 */
export async function ensureQueueTopology(
  client: SQSClient,
  queue: QueueName,
  settings: QueueSettings,
): Promise<QueueUrls> {
  const dlqName = dlqNameFor(queue);
  const dlqUrl = await ensureQueue(client, dlqName);
  const dlqArn = await queueArn(client, dlqUrl);

  const queueUrl = await ensureQueue(client, queue);

  // Re-applied on every call rather than only at creation, so a settings
  // change (e.g. a new visibilityTimeoutSeconds) reaches an already-existing
  // queue without a manual step.
  await client.send(
    new SetQueueAttributesCommand({
      QueueUrl: queueUrl,
      Attributes: {
        VisibilityTimeout: String(settings.visibilityTimeoutSeconds),
        RedrivePolicy: JSON.stringify({
          deadLetterTargetArn: dlqArn,
          maxReceiveCount: settings.maxReceiveCount,
        }),
      },
    }),
  );

  return { queueUrl, dlqUrl };
}

/** Ensure every one of the nine canonical queues + DLQs exist (test/dev bootstrap). */
export async function ensureAllQueues(
  client: SQSClient,
  settingsFor: (queue: QueueName) => QueueSettings,
): Promise<Record<QueueName, QueueUrls>> {
  const entries = await Promise.all(
    QUEUE_NAMES.map(async (name) => [name, await ensureQueueTopology(client, name, settingsFor(name))] as const),
  );
  return Object.fromEntries(entries) as Record<QueueName, QueueUrls>;
}
