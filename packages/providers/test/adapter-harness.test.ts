import { describe, expect, it } from 'vitest';
import {
  CONTRACT_GATES,
  FAILURE_FIXTURES,
  MOCK_PORTS,
  MOCK_SCENARIOS,
  MockStorageProvider,
  MockVideoProvider,
  isProviderError,
  type MockPortName,
  type MockScenario,
} from '../src/index';

/**
 * P4.05 and P4.10 — the adapter test harness (class 4).
 *
 * Table-driven over ports and fixtures (P4.10 AC-1), so a new adapter inherits
 * the whole matrix by appearing in `MOCK_PORTS` rather than by someone
 * remembering to write its tests.
 */

/** One representative call per port, so the harness can drive them uniformly. */
const PORT_CALLS: Record<MockPortName, (scenario: MockScenario) => Promise<unknown>> = {
  video: (scenario) =>
    MOCK_PORTS.video({ scenario }).submit({
      avatar: { vendor: 'mock', externalId: 'a' },
      audio: { vendor: 'mock', externalId: 'b' },
      script: 'hello',
      idempotencyKey: 'idem-key-fixture',
    }),
  avatar: (scenario) =>
    MOCK_PORTS.avatar({ scenario }).provision({
      displayName: 'Twin',
      consentRecordedAt: '2026-01-01T00:00:00.000Z',
    }),
  voice: (scenario) =>
    MOCK_PORTS.voice({ scenario }).createClone({
      displayName: 'Voice',
      consentRecordedAt: '2026-01-01T00:00:00.000Z',
      sampleAssets: [{ vendor: 'mock', externalId: 's' }],
    }),
  intelligence: (scenario) =>
    MOCK_PORTS.intelligence({ scenario }).complete({
      role: 'script-writer',
      instructions: 'Write.',
      input: 'topic',
    }),
  publishing: (scenario) =>
    MOCK_PORTS.publishing({ scenario }).publish({
      connection: { vendor: 'mock', externalId: 'c' },
      asset: { vendor: 'mock', externalId: 'v' },
      caption: 'hi',
      idempotencyKey: 'idem-key-fixture',
      aiGenerated: true,
    }),
  notification: (scenario) =>
    MOCK_PORTS.notification({ scenario }).send({
      channel: 'email',
      recipient: 'a@example.test',
      templateId: 't',
      variables: {},
      idempotencyKey: 'idem-key-fixture',
    }),
  storage: (scenario) =>
    MOCK_PORTS.storage({ scenario }).createUploadTarget({
      kind: 'media',
      contentType: 'video/mp4',
      maxByteLength: 1024,
      ttlSeconds: 60,
    }),
  balance: (scenario) => MOCK_PORTS.balance({ scenario }).getBalances('heygen'),
};

const PORT_NAMES = Object.keys(MOCK_PORTS) as MockPortName[];

describe('P4.05 AC-1 — every port has a mock covering the success path', () => {
  it('MOCK_PORTS covers every port that has a mock', () => {
    expect(PORT_NAMES.sort()).toEqual(
      ['avatar', 'balance', 'intelligence', 'notification', 'publishing', 'storage', 'video', 'voice'].sort(),
    );
  });

  it.each(PORT_NAMES)('%s succeeds on the success path', async (port) => {
    await expect(PORT_CALLS[port]('success')).resolves.toBeDefined();
  });
});

describe('P4.05 AC-2 / P4.10 AC-2 — every error class has a fixture, per port', () => {
  const nonProvisional = FAILURE_FIXTURES.filter((f) => f.provisionalGate === undefined);

  it('the fixture set covers every taxonomy class', () => {
    expect(new Set(nonProvisional.map((f) => f.expected))).toEqual(
      new Set(['timeout', 'rate_limit', 'unavailable', 'authentication', 'quota_exceeded', 'rejected', 'unknown']),
    );
  });

  // AC-1: the matrix is ports × fixtures, generated rather than written out.
  for (const port of PORT_NAMES) {
    for (const fixture of nonProvisional) {
      it(`${port} maps fixture "${fixture.id}" to ${fixture.expected}`, async () => {
        try {
          await PORT_CALLS[port](fixture.id as MockScenario);
          expect.unreachable(`${port}/${fixture.id} should have failed`);
        } catch (error) {
          expect(isProviderError(error)).toBe(true);
          if (isProviderError(error)) expect(error.errorClass).toBe(fixture.expected);
        }
      });
    }
  }
});

describe('P4.05 AC-3 / P4.10 AC-3 — provisional fixtures are skipped with their gate named', () => {
  const provisional = FAILURE_FIXTURES.filter((f) => f.provisionalGate !== undefined);

  it('every named gate is declared', () => {
    expect(Object.keys(CONTRACT_GATES).sort()).toEqual(
      ['GATE-COST01', 'GATE-HG04', 'GATE-MT02', 'GATE-TT02'].sort(),
    );
    expect(provisional.length).toBe(4);
  });

  for (const fixture of provisional) {
    // Skipped, not omitted: the gate appears in the test report, so the
    // outstanding contract is visible rather than forgotten (ASM-P4-01).
    it.skip(`[${fixture.provisionalGate}] ${fixture.id} — ${CONTRACT_GATES[fixture.provisionalGate!]}`, () => {
      expect.unreachable('gated contract; shape is unconfirmed');
    });
  }

  it('each provisional fixture names a declared gate', () => {
    for (const fixture of provisional) {
      expect(CONTRACT_GATES).toHaveProperty(fixture.provisionalGate!);
    }
  });
});

describe('P4.05 AC-4 — mocks are deterministic', () => {
  it.each(PORT_NAMES)('%s yields identical output for identical input', async (port) => {
    const a = await PORT_CALLS[port]('success');
    const b = await PORT_CALLS[port]('success');
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('the same idempotency key yields the same job ref (architecture.md §7)', async () => {
    const request = {
      avatar: { vendor: 'mock' as const, externalId: 'a' },
      audio: { vendor: 'mock' as const, externalId: 'b' },
      script: 'hello',
      idempotencyKey: 'stable-idem-key-1',
    };
    const first = await new MockVideoProvider().submit(request);
    const second = await new MockVideoProvider().submit(request);
    expect(first).toEqual(second);
  });

  it('a different key yields a different ref', async () => {
    const base = {
      avatar: { vendor: 'mock' as const, externalId: 'a' },
      audio: { vendor: 'mock' as const, externalId: 'b' },
      script: 'hello',
    };
    const a = await new MockVideoProvider().submit({ ...base, idempotencyKey: 'key-one-aaaa' });
    const b = await new MockVideoProvider().submit({ ...base, idempotencyKey: 'key-two-bbbb' });
    expect(a.externalId).not.toBe(b.externalId);
  });

  it('embeddings are deterministic and bounded', async () => {
    const provider = MOCK_PORTS.intelligence();
    const a = await provider.embed({ role: 'embedder', inputs: ['alpha', 'beta'] });
    const b = await provider.embed({ role: 'embedder', inputs: ['alpha', 'beta'] });
    expect(a).toEqual(b);
    for (const vector of a) for (const value of vector) expect(Math.abs(value)).toBeLessThanOrEqual(1);
  });

  it('uses no clock or randomness — timestamps are fixed', async () => {
    const target = await MOCK_PORTS.storage().createUploadTarget({
      kind: 'media', contentType: 'video/mp4', maxByteLength: 1, ttlSeconds: 1,
    });
    expect(target.expiresAt).toBe('2026-01-01T00:00:00.000Z');
  });
});

describe('P4.05 AC-5 — the completed-but-unretrievable generation can be forced', () => {
  it('poll reports success while fetchAsset fails (P11.10 depends on this)', async () => {
    const provider = new MockVideoProvider({ scenario: 'completed-unretrievable' });
    const ref = { vendor: 'mock' as const, externalId: 'job-1' };

    const state = await provider.poll(ref);
    expect(state.status, 'the provider completed the work').toBe('succeeded');

    await expect(provider.fetchAsset(ref)).rejects.toSatisfy(
      (error: unknown) => isProviderError(error),
    );
  });

  it('the scenario is part of the declared scenario set', () => {
    expect(MOCK_SCENARIOS).toContain('completed-unretrievable');
  });
});

describe('no mock can reach a real host', () => {
  it('every URL a mock emits is under a reserved .invalid domain (RFC 2606)', async () => {
    const storage = new MockStorageProvider();
    const upload = await storage.createUploadTarget({
      kind: 'media', contentType: 'video/mp4', maxByteLength: 1, ttlSeconds: 1,
    });
    const read = await storage.createSignedRead({
      asset: { vendor: 'mock', externalId: 'x' }, ttlSeconds: 1,
    });
    const post = await MOCK_PORTS.publishing().publish({
      connection: { vendor: 'mock', externalId: 'c' },
      asset: { vendor: 'mock', externalId: 'v' },
      caption: '',
      idempotencyKey: 'idem-key-fixture',
      aiGenerated: true,
    });

    for (const url of [upload.url, read.url, post.permalink!]) {
      expect(url, `${url} must not be able to resolve`).toMatch(/\.invalid(\/|$)/);
    }
  });

  it('social tokens are ciphertext handles, never plaintext (FF-10)', async () => {
    const tokens = await MOCK_PORTS.publishing().refreshToken({ vendor: 'mock', externalId: 'c' });
    expect(tokens.accessTokenCiphertext).toBeTruthy();
    expect(tokens).not.toHaveProperty('accessToken');
    expect(tokens).not.toHaveProperty('refreshToken');
  });
});
