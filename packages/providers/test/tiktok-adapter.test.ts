import { describe, expect, it } from 'vitest';
import { TikTokPublishingProvider, TikTokDisclosureUnresolvedError, isProviderError, type TikTokTransport } from '../src/index';
import type { PublishRequest } from '@vyra/contracts';

/**
 * P13.08 (unaudited restriction) + P13.09 (AI disclosure block) — class 4
 * adapter suite. GATE-TT01/GATE-TT02-dependent fixtures are exercised
 * against this adapter's own documented defaults (unaudited, unresolved
 * disclosure mapping) rather than against a guessed live wire shape.
 */

const REQUEST: PublishRequest = {
  connection: { vendor: 'tiktok', externalId: 'creator-1' },
  asset: { vendor: 'tiktok', externalId: 'video-1' },
  caption: 'hello',
  idempotencyKey: 'idem-key-fixture',
  aiGenerated: true,
};

function eligibleTransport(overrides: Partial<TikTokTransport> = {}): TikTokTransport {
  return {
    fetchCreatorInfo: async () => ({ privateAccount: true, eligible: true }),
    publish: async () => ({ postId: 'tt-1' }),
    fetchMetrics: async () => ({ capturedAt: new Date().toISOString(), values: {} }),
    refreshToken: async () => ({ accessTokenCiphertext: 'ct', expiresAt: new Date().toISOString() }),
    ...overrides,
  };
}

describe('AC-2 — creator eligibility is queried before every post', () => {
  it('publish refuses when the creator is not eligible, without a publish call', async () => {
    let publishCalled = false;
    const provider = new TikTokPublishingProvider({
      transport: eligibleTransport({
        fetchCreatorInfo: async () => ({ privateAccount: true, eligible: false }),
        publish: async () => { publishCalled = true; return { postId: 'never' }; },
      }),
      audited: true,
      aigcFieldResolved: true,
    });
    await expect(provider.publish(REQUEST)).rejects.toSatisfy((e: unknown) => isProviderError(e) && e.errorClass === 'rejected');
    expect(publishCalled).toBe(false);
  });
});

describe('AC-3 (P13.08) — an unaudited app always forces SELF_ONLY', () => {
  it('a publish request is forced SELF_ONLY regardless of what was implicitly wanted', async () => {
    let requestedVisibility: string | undefined;
    const provider = new TikTokPublishingProvider({
      transport: eligibleTransport({
        publish: async (input) => { requestedVisibility = input.visibility; return { postId: 'tt-2' }; },
      }),
      audited: false,
      aigcFieldResolved: true,
    });
    const ref = await provider.publish(REQUEST);
    expect(requestedVisibility).toBe('SELF_ONLY');
    expect(ref.externalId).toBe('tt-2');
  });

  it('an audited app is not forced SELF_ONLY', async () => {
    let requestedVisibility: string | undefined;
    const provider = new TikTokPublishingProvider({
      transport: eligibleTransport({
        publish: async (input) => { requestedVisibility = input.visibility; return { postId: 'tt-3' }; },
      }),
      audited: true,
      aigcFieldResolved: true,
    });
    await provider.publish(REQUEST);
    expect(requestedVisibility).toBe('PUBLIC');
  });
});

describe('EX-P13-03 / GATE-TT02 — an unresolved AI-disclosure mapping blocks publication before any call', () => {
  it('publish throws before fetchCreatorInfo or publish are ever called', async () => {
    let creatorInfoCalled = false;
    let publishCalled = false;
    const provider = new TikTokPublishingProvider({
      transport: eligibleTransport({
        fetchCreatorInfo: async () => { creatorInfoCalled = true; return { privateAccount: true, eligible: true }; },
        publish: async () => { publishCalled = true; return { postId: 'never' }; },
      }),
      audited: true,
      // aigcFieldResolved omitted — defaults to false (GATE-TT02).
    });
    await expect(provider.publish(REQUEST)).rejects.toBeInstanceOf(TikTokDisclosureUnresolvedError);
    expect(creatorInfoCalled).toBe(false);
    expect(publishCalled).toBe(false);
  });

  it('a non-AI-generated request is unaffected by the unresolved mapping', async () => {
    const provider = new TikTokPublishingProvider({
      transport: eligibleTransport(),
      audited: true,
    });
    const ref = await provider.publish({ ...REQUEST, aiGenerated: false });
    expect(ref.externalId).toBe('tt-1');
  });
});
