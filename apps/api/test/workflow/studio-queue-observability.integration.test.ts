import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { queue } from '@vyra/database';
import { bootTestApp, stopHarness, type TestApp } from '../identity/support/test-app';
import {
  startEphemeralLocalstack,
  stopEphemeralLocalstack,
} from '../../../../packages/database/test/support/ephemeral-localstack';

/**
 * ADR-0036 (P15.13 dependency closure) — `GET /studio/queues`'s
 * `sqsQueues` field, proven against real LocalStack SQS (never mocked SDK
 * calls, never live AWS in CI — `discoverHostPort`'s same ephemeral-port
 * harness this ADR's other half fixes).
 */

const ls = startEphemeralLocalstack();
let t: TestApp;

function cookiesFrom(res: request.Response): { cookieHeader: string; csrf: string } {
  const cookies = (res.headers['set-cookie'] as unknown as string[]) ?? [];
  const cookieHeader = cookies.map((c) => c.split(';')[0]).join('; ');
  const csrfMatch = /vyra_csrf=([^;]+)/.exec(cookies.find((c) => c.startsWith('vyra_csrf=')) ?? '');
  if (!csrfMatch) throw new Error('no vyra_csrf cookie');
  return { cookieHeader, csrf: csrfMatch[1]! };
}

beforeAll(async () => {
  if (!ls.available) throw new Error(`LocalStack harness unavailable: ${ls.reason}`);
  // Real topology against real (local) SQS — the same call `ensureAllQueues`
  // makes for every other class-9 suite.
  const client = queue.createSqsClient({ endpoint: ls.endpoint });
  await queue.ensureAllQueues(client, () => queue.DEFAULT_QUEUE_SETTINGS);

  t = await bootTestApp({ sqsEndpoint: ls.endpoint });
}, 120_000);

afterAll(async () => {
  await t?.close();
  stopHarness();
  stopEphemeralLocalstack();
});

describe('ADR-0036 — GET /studio/queues reads real SQS attributes, never a fabricated number', () => {
  it('reports every canonical queue as available once its topology is provisioned', async () => {
    const user = await t.seedInternalUser({ internalRole: 'OPERATIONS_MANAGER' });
    const login = await request(t.server).post('/api/v1/auth/login').send({ email: user.email, password: user.password });
    const { cookieHeader } = cookiesFrom(login);

    const res = await request(t.server).get('/api/v1/studio/queues').set('Cookie', cookieHeader);
    expect(res.status).toBe(200);
    expect(res.body.sqsQueues).toHaveLength(queue.QUEUE_NAMES.length);
    for (const entry of res.body.sqsQueues) {
      expect(entry.available, `queue "${entry.queue}" reported unavailable: ${entry.reason}`).toBe(true);
      expect(entry.depth).toBeGreaterThanOrEqual(0);
      expect(entry.inFlight).toBeGreaterThanOrEqual(0);
      expect(entry.dlqDepth).toBeGreaterThanOrEqual(0);
    }
    // Still binds the real content-item-state view alongside it (unchanged by this ADR).
    expect(Array.isArray(res.body.data)).toBe(true);
  });

  it('a queue that genuinely does not exist reports unavailable with a reason, never a fabricated 0', async () => {
    const isolatedClient = queue.createSqsClient({ endpoint: ls.endpoint });
    // A name no topology ever created — the "not provisioned" branch,
    // proven real rather than assumed. `getQueueDepthMetrics` restricts its
    // public type to the nine canonical names; this is the one deliberate
    // test-only bypass to exercise the not-found path with an arbitrary name.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const neverProvisioned = await queue.getQueueDepthMetrics(isolatedClient, 'vyra-adr0036-never-provisioned' as any);
    expect(neverProvisioned.available).toBe(false);
    if (!neverProvisioned.available) expect(neverProvisioned.reason).toBeTruthy();

    const provisioned = await queue.getQueueDepthMetrics(isolatedClient, 'notification-send');
    expect(provisioned.available).toBe(true);
  });
});
