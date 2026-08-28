import { createHash } from 'node:crypto';
import type { ExternalPostRef, ProviderRef } from '@vyra/contracts';
import type { MetaTransport } from '@vyra/providers';
import type { TikTokTransport } from '@vyra/providers';

/**
 * `PROVIDER_MODE=mock` transports for the Meta/TikTok adapters (FF-08 — no
 * billable call). Deterministic, same shape as `packages/providers/src/
 * mock/adapters.ts`'s `derivedId`: the same idempotency key always derives
 * the same platform post id, which is what P13.12/FF-29's "a double publish
 * yields exactly one external_post_id" is provable against.
 */

function derived(namespace: string, input: unknown): string {
  const hash = createHash('sha256').update(`${namespace}:${JSON.stringify(input ?? null)}`).digest('hex');
  return `${namespace}-${hash.slice(0, 24)}`;
}

export interface MockTransportOptions {
  /** A creator-eligibility override for TikTok fixtures (defaults to eligible, non-private). */
  tiktokCreator?: { privateAccount: boolean; eligible: boolean };
}

export class MockMetaTransport implements MetaTransport {
  constructor(private readonly options: MockTransportOptions = {}) {}

  async publish(input: { connection: ProviderRef; asset: ProviderRef; caption: string; aiGenerated: boolean; idempotencyKey: string }) {
    const postId = derived('meta-post', input.idempotencyKey);
    return { postId, permalink: `https://meta.mock.invalid/p/${postId}` };
  }

  /**
   * P14.04 — the Meta Graph API's own insight field names (never a VYRA
   * vocabulary word), so the per-platform normalizer has something real to
   * map. Meta returns no watch-time metric here, matching a photo/reel
   * insights response: `watch_time`/`avg_watch_time` stay unmapped, proving
   * I-PF1's "absence never means zero" rather than every field being
   * incidentally present in every fixture.
   */
  async fetchMetrics(ref: ExternalPostRef) {
    const digest = createHash('sha256').update(`meta-metrics:${ref.externalId}`).digest();
    return {
      capturedAt: new Date().toISOString(),
      values: {
        impressions: digest[0]! * 37,
        reach: digest[1]! * 29,
        like_count: digest[2]! * 3,
        comment_count: digest[3]!,
        share_count: digest[4]!,
        saved_count: digest[5]!,
      },
    };
  }

  async refreshToken(connection: ProviderRef) {
    return {
      accessTokenCiphertext: derived('meta-ct-access', connection.externalId),
      refreshTokenCiphertext: derived('meta-ct-refresh', connection.externalId),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    };
  }
}

export class MockTikTokTransport implements TikTokTransport {
  constructor(private readonly options: MockTransportOptions = {}) {}

  async fetchCreatorInfo(_connection: ProviderRef) {
    return this.options.tiktokCreator ?? { privateAccount: true, eligible: true };
  }

  async publish(input: { connection: ProviderRef; asset: ProviderRef; caption: string; visibility: 'SELF_ONLY' | 'PUBLIC'; idempotencyKey: string }) {
    const postId = derived('tiktok-post', input.idempotencyKey);
    return { postId, permalink: `https://tiktok.mock.invalid/p/${postId}` };
  }

  /**
   * P14.04 — the TikTok Display/Research API's own field names. TikTok
   * returns no reach or saved-post equivalent here (its public video-query
   * fields do not expose them the way Meta's insights do), proving the same
   * platforms-do-not-return-the-same-metrics rule from the other side:
   * `reach`/`saves` stay unmapped for TikTok while `watch_time`/
   * `avg_watch_time` do not for Meta.
   */
  async fetchMetrics(ref: ExternalPostRef) {
    const digest = createHash('sha256').update(`tiktok-metrics:${ref.externalId}`).digest();
    return {
      capturedAt: new Date().toISOString(),
      values: {
        play_count: digest[0]! * 41,
        digg_count: digest[1]! * 5,
        comment_count: digest[2]!,
        share_count: digest[3]!,
        total_time_watched: digest[4]! * 1000,
        average_time_watched: digest[5]!,
      },
    };
  }

  async refreshToken(connection: ProviderRef) {
    return {
      accessTokenCiphertext: derived('tiktok-ct-access', connection.externalId),
      refreshTokenCiphertext: derived('tiktok-ct-refresh', connection.externalId),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    };
  }
}
