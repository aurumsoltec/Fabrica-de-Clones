import { describe, expect, it } from 'vitest';
import { MetaPublishingProvider, isProviderError, type MetaTransport } from '../src/index';
import type { PublishRequest } from '@vyra/contracts';

/**
 * P13.07 — class 4 adapter suite: every documented Meta failure maps to its
 * declared P4.02 class (AC-2); success returns the platform's own post id
 * (AC-4); no billable call ever happens (FF-08 — `transport` is a fixture,
 * never a real HTTP client).
 */

const REQUEST: PublishRequest = {
  connection: { vendor: 'meta', externalId: 'page-1' },
  asset: { vendor: 'meta', externalId: 'video-1' },
  caption: 'hello',
  idempotencyKey: 'idem-key-fixture',
  aiGenerated: true,
};

function transportThrowing(input: unknown): MetaTransport {
  return {
    publish: async () => { throw input; },
    fetchMetrics: async () => { throw input; },
    refreshToken: async () => { throw input; },
  };
}

describe('AC-4 — success returns the platform post id, invented nowhere else', () => {
  it('publish resolves an ExternalPostRef from the transport result', async () => {
    const provider = new MetaPublishingProvider({
      publish: async () => ({ postId: 'ig-12345', permalink: 'https://instagram.com/p/12345' }),
      fetchMetrics: async () => ({ capturedAt: new Date().toISOString(), values: {} }),
      refreshToken: async () => ({ accessTokenCiphertext: 'ct', expiresAt: new Date().toISOString() }),
    });
    const ref = await provider.publish(REQUEST);
    expect(ref).toEqual({ vendor: 'meta', externalId: 'ig-12345', permalink: 'https://instagram.com/p/12345' });
  });
});

describe('AC-2 — every documented Meta failure maps to its declared class', () => {
  it.each([
    ['ppa_required', 'rejected'],
    ['two_factor_required', 'rejected'],
    ['insufficient_role', 'authentication'],
  ] as const)('subcode "%s" maps to class "%s"', async (subcode, expectedClass) => {
    const provider = new MetaPublishingProvider(transportThrowing({ subcode }));
    try {
      await provider.publish(REQUEST);
      expect.unreachable('publish should have thrown');
    } catch (error) {
      expect(isProviderError(error)).toBe(true);
      if (isProviderError(error)) expect(error.errorClass).toBe(expectedClass);
    }
  });

  it('AC-3 — a rate-limit response maps to the retryable rate_limit class', async () => {
    const provider = new MetaPublishingProvider(transportThrowing({ status: 429, retryAfterSeconds: 30 }));
    try {
      await provider.publish(REQUEST);
      expect.unreachable('publish should have thrown');
    } catch (error) {
      expect(isProviderError(error)).toBe(true);
      if (isProviderError(error)) {
        expect(error.errorClass).toBe('rate_limit');
        expect(error.retryable).toBe(true);
      }
    }
  });

  it('an invalid token maps to authentication', async () => {
    const provider = new MetaPublishingProvider(transportThrowing({ status: 401 }));
    try {
      await provider.publish(REQUEST);
      expect.unreachable('publish should have thrown');
    } catch (error) {
      expect(isProviderError(error)).toBe(true);
      if (isProviderError(error)) expect(error.errorClass).toBe('authentication');
    }
  });
});

describe('AC-1 — no vendor type crosses into the domain', () => {
  it('the port surface exposes only ExternalPostRef/RawMetrics/TokenSet, never a Meta-shaped object', async () => {
    const provider = new MetaPublishingProvider({
      publish: async () => ({ postId: 'ig-1' }),
      fetchMetrics: async () => ({ capturedAt: new Date().toISOString(), values: { likes: 3 } }),
      refreshToken: async () => ({ accessTokenCiphertext: 'ct', expiresAt: new Date().toISOString() }),
    });
    const metrics = await provider.fetchMetrics({ vendor: 'meta', externalId: 'ig-1' });
    expect(metrics.post).toEqual({ vendor: 'meta', externalId: 'ig-1' });
    expect(metrics.values).toEqual({ likes: 3 });
  });
});
