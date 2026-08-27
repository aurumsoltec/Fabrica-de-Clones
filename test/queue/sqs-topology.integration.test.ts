import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { queue } from '@vyra/database';
import {
  startEphemeralLocalstack,
  stopEphemeralLocalstack,
} from '../../packages/database/test/support/ephemeral-localstack';

/**
 * P7.03 verification gate — class 9 queue/DLQ topology, against LocalStack.
 */

const {
  DEFAULT_QUEUE_SETTINGS,
  QUEUE_NAMES,
  createSqsClient,
  dlqNameFor,
  ensureAllQueues,
  getQueueAttributes,
} = queue;

const ls = startEphemeralLocalstack();
const client = ls.available ? createSqsClient({ endpoint: ls.endpoint }) : undefined;

beforeAll(() => {
  if (!ls.available) throw new Error(`harness unavailable: ${ls.reason}`);
}, 120_000);

afterAll(() => {
  stopEphemeralLocalstack();
});

describe('AC-1 — every worker has its own queue and DLQ; no queue is shared as a DLQ target', () => {
  it('creates all nine canonical queues, each with a distinct DLQ', async () => {
    const urls = await ensureAllQueues(client!, () => DEFAULT_QUEUE_SETTINGS);

    expect(Object.keys(urls).sort()).toEqual([...QUEUE_NAMES].sort());

    const dlqUrls = new Set(Object.values(urls).map((u) => u.dlqUrl));
    expect(dlqUrls.size).toBe(QUEUE_NAMES.length); // one distinct DLQ per queue
  }, 60_000);

  it('each DLQ is named "<queue>-dlq"', () => {
    for (const queue of QUEUE_NAMES) {
      expect(dlqNameFor(queue)).toBe(`${queue}-dlq`);
    }
  });
});

describe('AC-2 — visibility timeout and retry budget (maxReceiveCount) come from configuration', () => {
  it('the queue carries the configured VisibilityTimeout and RedrivePolicy', async () => {
    const settings = { visibilityTimeoutSeconds: 42, maxReceiveCount: 3 };
    const urls = await ensureAllQueues(client!, () => settings);
    const { queueUrl } = urls['publish'];

    const attrs = await getQueueAttributes(client!, queueUrl, ['VisibilityTimeout', 'RedrivePolicy']);

    expect(attrs.VisibilityTimeout).toBe('42');
    const redrive = JSON.parse(attrs.RedrivePolicy ?? '{}');
    expect(redrive.maxReceiveCount).toBe(3);
  }, 60_000);
});
