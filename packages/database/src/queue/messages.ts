import {
  ChangeMessageVisibilityCommand,
  DeleteMessageCommand,
  GetQueueAttributesCommand,
  QueueAttributeName,
  ReceiveMessageCommand,
  SendMessageCommand,
  type Message,
  type SQSClient,
} from '@aws-sdk/client-sqs';
/**
 * Message operations (P7.03 AC-2, AC-3, AC-4).
 *
 * `moveToDlq` is the primary dead-lettering path (see `topology.ts`'s doc):
 * it records the error class as a message attribute on the DLQ copy, which
 * native SQS redrive-policy dead-lettering cannot do, since it moves the
 * message verbatim.
 */

export async function sendMessage(
  client: SQSClient,
  queueUrl: string,
  body: unknown,
): Promise<{ messageId: string }> {
  const result = await client.send(
    new SendMessageCommand({ QueueUrl: queueUrl, MessageBody: JSON.stringify(body) }),
  );
  if (!result.MessageId) throw new Error(`SQS did not return a MessageId for ${queueUrl}`);
  return { messageId: result.MessageId };
}

export interface ReceivedMessage {
  receiptHandle: string;
  body: unknown;
  /** SQS's own delivery counter — 1 on first delivery. */
  approximateReceiveCount: number;
  /** Epoch ms the message was originally sent, when requested. */
  sentTimestamp: number | null;
  /** The `errorClass` message attribute, present only on a DLQ message (P7.03 AC-3). */
  errorClass: string | null;
}

export async function receiveMessages(
  client: SQSClient,
  queueUrl: string,
  options: { maxMessages?: number; waitTimeSeconds?: number; visibilityTimeoutSeconds?: number } = {},
): Promise<ReceivedMessage[]> {
  const result = await client.send(
    new ReceiveMessageCommand({
      QueueUrl: queueUrl,
      MaxNumberOfMessages: options.maxMessages ?? 1,
      WaitTimeSeconds: options.waitTimeSeconds ?? 0,
      // Omitted (existing behaviour, unchanged) uses the queue's own
      // configured default; an operational *peek* (ADR-0037, P22.05 AC-5)
      // passes 0 explicitly so inspecting the DLQ never delays a later
      // real redrive.
      ...(options.visibilityTimeoutSeconds !== undefined ? { VisibilityTimeout: options.visibilityTimeoutSeconds } : {}),
      MessageSystemAttributeNames: ['ApproximateReceiveCount', 'SentTimestamp'],
      MessageAttributeNames: ['errorClass'],
    }),
  );
  return (result.Messages ?? []).map((message: Message) => ({
    receiptHandle: message.ReceiptHandle!,
    body: JSON.parse(message.Body ?? 'null'),
    approximateReceiveCount: Number(message.Attributes?.ApproximateReceiveCount ?? '1'),
    sentTimestamp: message.Attributes?.SentTimestamp
      ? Number(message.Attributes.SentTimestamp)
      : null,
    errorClass: message.MessageAttributes?.errorClass?.StringValue ?? null,
  }));
}

export async function deleteMessage(
  client: SQSClient,
  queueUrl: string,
  receiptHandle: string,
): Promise<void> {
  await client.send(new DeleteMessageCommand({ QueueUrl: queueUrl, ReceiptHandle: receiptHandle }));
}

/** Delay the next redelivery attempt — used to apply the backoff schedule (AC-2). */
export async function delayRedelivery(
  client: SQSClient,
  queueUrl: string,
  receiptHandle: string,
  delaySeconds: number,
): Promise<void> {
  await client.send(
    new ChangeMessageVisibilityCommand({
      QueueUrl: queueUrl,
      ReceiptHandle: receiptHandle,
      VisibilityTimeout: Math.min(43_200, Math.max(0, Math.round(delaySeconds))),
    }),
  );
}

/**
 * Move a message to its DLQ, recording the error class (AC-3), then remove it
 * from the source queue. Never drops it silently — the send is attempted
 * first, and the source delete only follows a successful send.
 */
export async function moveToDlq(
  client: SQSClient,
  params: {
    sourceQueueUrl: string;
    dlqUrl: string;
    receiptHandle: string;
    body: unknown;
    /** A `workflows-state-machines.md` §5 `ErrorClass`, or a harness-level rejection reason. */
    errorClass: string;
  },
): Promise<void> {
  await client.send(
    new SendMessageCommand({
      QueueUrl: params.dlqUrl,
      MessageBody: JSON.stringify(params.body),
      MessageAttributes: {
        errorClass: { DataType: 'String', StringValue: params.errorClass },
      },
    }),
  );
  await deleteMessage(client, params.sourceQueueUrl, params.receiptHandle);
}

/** Read raw SQS queue attributes — e.g. `VisibilityTimeout`, `RedrivePolicy` (test/ops use). */
export async function getQueueAttributes(
  client: SQSClient,
  queueUrl: string,
  attributeNames: string[],
): Promise<Record<string, string>> {
  const result = await client.send(
    new GetQueueAttributesCommand({
      QueueUrl: queueUrl,
      AttributeNames: attributeNames as QueueAttributeName[],
    }),
  );
  return result.Attributes ?? {};
}

/**
 * Approximate age of the oldest message on the queue, in milliseconds, or
 * `null` when empty (AC-4 — the NFR-07 queue-age metric shape).
 *
 * SQS exposes no direct "oldest message age" attribute; this peeks the
 * longest-waiting message's `SentTimestamp` and immediately releases it
 * (`VisibilityTimeout: 0`) so the peek never delays real processing.
 */
export async function queueAgeMs(client: SQSClient, queueUrl: string): Promise<number | null> {
  const result = await client.send(
    new ReceiveMessageCommand({
      QueueUrl: queueUrl,
      MaxNumberOfMessages: 1,
      MessageSystemAttributeNames: ['SentTimestamp'],
      VisibilityTimeout: 0,
    }),
  );
  const message = result.Messages?.[0];
  const sentTimestamp = message?.Attributes?.SentTimestamp;
  if (!sentTimestamp) return null;
  return Date.now() - Number(sentTimestamp);
}
