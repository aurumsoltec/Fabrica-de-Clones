import type { SQSClient } from '@aws-sdk/client-sqs';
import type { OutboxPublisher, PublishableDomainEvent } from '../outbox-relay';
import { sendMessage } from './messages';

/**
 * The relay's SQS-backed `OutboxPublisher` (P7.02 port, P7.03 implementation).
 *
 * Event-to-queue routing is not yet defined anywhere in the architecture —
 * `NG3` fixes that the transition/workflow engine, which owns it, is `P8`.
 * `resolveQueueUrl` is therefore an injected function rather than a guessed
 * convention: this module fixes *how* a resolved event reaches SQS, not
 * *which* queue a given event name resolves to.
 */
export class SqsOutboxPublisher implements OutboxPublisher {
  constructor(
    private readonly client: SQSClient,
    private readonly resolveQueueUrl: (event: PublishableDomainEvent) => string,
  ) {}

  async publish(event: PublishableDomainEvent): Promise<void> {
    const queueUrl = this.resolveQueueUrl(event);
    await sendMessage(this.client, queueUrl, event);
  }
}
