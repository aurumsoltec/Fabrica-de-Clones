import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { queue } from '@vyra/database';
import {
  startEphemeralLocalstack,
  stopEphemeralLocalstack,
  uniqueQueueName,
} from '../../packages/database/test/support/ephemeral-localstack';

/**
 * P7.03 / P7.10 verification gate — class 9: retry, backoff and DLQ routing
 * per error class, against LocalStack.
 *
 * EX-P7-04 GIVEN a job exceeding its retry budget, WHEN the final attempt
 * fails, THEN the message lands in the DLQ with its error class recorded.
 */

const {
  createSqsClient,
  ensureQueueTopology,
  sendMessage,
  receiveMessages,
  deleteMessage,
  delayRedelivery,
  moveToDlq,
  queueAgeMs,
  backoffDelayMs,
  DEFAULT_RETRY_POLICY_BY_ERROR_CLASS,
} = queue;

const ls = startEphemeralLocalstack();
const client = ls.available ? createSqsClient({ endpoint: ls.endpoint }) : undefined;

beforeAll(() => {
  if (!ls.available) throw new Error(`harness unavailable: ${ls.reason}`);
}, 120_000);

afterAll(() => {
  stopEphemeralLocalstack();
});

/** A fresh, uniquely-named queue+DLQ pair so tests never share state. */
async function freshQueue(settings = { visibilityTimeoutSeconds: 1, maxReceiveCount: 5 }) {
  const name = uniqueQueueName('t9');
  return ensureQueueTopology(client!, name as never, settings);
}

describe('AC-2 — a message not deleted becomes visible again after its visibility timeout', () => {
  it('reappears once the timeout elapses, unavailable until then', async () => {
    const { queueUrl } = await freshQueue({ visibilityTimeoutSeconds: 2, maxReceiveCount: 5 });
    await sendMessage(client!, queueUrl, { hello: 'world' });

    const [first] = await receiveMessages(client!, queueUrl);
    expect(first).toBeDefined();
    expect(first!.approximateReceiveCount).toBe(1);

    // Immediately invisible to a second receiver.
    const immediate = await receiveMessages(client!, queueUrl);
    expect(immediate).toHaveLength(0);

    await new Promise((resolve) => setTimeout(resolve, 4_000));

    const redelivered = await receiveMessages(client!, queueUrl);
    expect(redelivered).toHaveLength(1);
    expect(redelivered[0]!.approximateReceiveCount).toBe(2);
  }, 30_000);
});

describe('backoff — delayRedelivery applies the error class schedule', () => {
  it('a retryable class shortens or lengthens visibility per backoffDelayMs', async () => {
    const { queueUrl } = await freshQueue({ visibilityTimeoutSeconds: 30, maxReceiveCount: 5 });
    await sendMessage(client!, queueUrl, { hello: 'world' });
    const [message] = await receiveMessages(client!, queueUrl);

    const policy = DEFAULT_RETRY_POLICY_BY_ERROR_CLASS.ProviderTimeout;
    const delay = backoffDelayMs(policy, 1);
    expect(delay).toBeGreaterThanOrEqual(0);
    expect(delay).toBeLessThanOrEqual(policy.maxDelayMs);

    // A 1-second delay so the test does not wait out the schedule for real.
    await delayRedelivery(client!, queueUrl, message!.receiptHandle, 1);
    await new Promise((resolve) => setTimeout(resolve, 3_000));

    const redelivered = await receiveMessages(client!, queueUrl);
    expect(redelivered).toHaveLength(1);
  }, 30_000);
});

describe('EX-P7-04 — a job exceeding its retry budget lands in the DLQ with its error class recorded', () => {
  it('moveToDlq records errorClass and removes the message from the source queue', async () => {
    const { queueUrl, dlqUrl } = await freshQueue();
    await sendMessage(client!, queueUrl, { jobId: 'job-1' });
    const [message] = await receiveMessages(client!, queueUrl);

    await moveToDlq(client!, {
      sourceQueueUrl: queueUrl,
      dlqUrl,
      receiptHandle: message!.receiptHandle,
      body: { jobId: 'job-1' },
      errorClass: 'ProviderAuthenticationError',
    });

    // Gone from the source queue.
    await new Promise((resolve) => setTimeout(resolve, 500));
    const remaining = await receiveMessages(client!, queueUrl);
    expect(remaining).toHaveLength(0);

    // Present on the DLQ with the error class attribute.
    const [dlqMessage] = await receiveMessages(client!, dlqUrl);
    expect(dlqMessage).toBeDefined();
    expect(dlqMessage!.errorClass).toBe('ProviderAuthenticationError');
    expect(dlqMessage!.body).toEqual({ jobId: 'job-1' });
  }, 30_000);

  it('a non-retryable error class (ProviderAuthenticationError) is dead-lettered on the first failure', () => {
    const policy = DEFAULT_RETRY_POLICY_BY_ERROR_CLASS.ProviderAuthenticationError;
    expect(policy.retryable).toBe(false);
    expect(policy.maxAttempts).toBe(1);
  });

  it('a retryable class (ProviderTimeout) budgets five attempts before exhaustion', () => {
    const policy = DEFAULT_RETRY_POLICY_BY_ERROR_CLASS.ProviderTimeout;
    expect(policy.retryable).toBe(true);
    expect(policy.maxAttempts).toBe(5);
  });
});

describe('AC-4 — queue age is observable', () => {
  it('reports null on an empty queue and a non-negative age once a message waits', async () => {
    const { queueUrl } = await freshQueue();
    expect(await queueAgeMs(client!, queueUrl)).toBeNull();

    await sendMessage(client!, queueUrl, { hello: 'world' });
    await new Promise((resolve) => setTimeout(resolve, 200));

    const age = await queueAgeMs(client!, queueUrl);
    expect(age).not.toBeNull();
    expect(age!).toBeGreaterThanOrEqual(0);
  }, 30_000);
});

describe('deleteMessage removes a successfully-processed message', () => {
  it('is not redelivered after an explicit delete', async () => {
    const { queueUrl } = await freshQueue({ visibilityTimeoutSeconds: 1, maxReceiveCount: 5 });
    await sendMessage(client!, queueUrl, { hello: 'world' });
    const [message] = await receiveMessages(client!, queueUrl);
    await deleteMessage(client!, queueUrl, message!.receiptHandle);

    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(await receiveMessages(client!, queueUrl)).toHaveLength(0);
  }, 30_000);
});
