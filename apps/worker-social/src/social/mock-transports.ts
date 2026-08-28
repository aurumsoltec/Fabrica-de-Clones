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

  async fetchMetrics(ref: ExternalPostRef) {
    const digest = createHash('sha256').update(ref.externalId).digest();
    return { capturedAt: '2026-01-01T00:00:00.000Z', values: { views: digest[0]!, likes: digest[1]! } };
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

  async fetchMetrics(ref: ExternalPostRef) {
    const digest = createHash('sha256').update(ref.externalId).digest();
    return { capturedAt: '2026-01-01T00:00:00.000Z', values: { views: digest[0]!, likes: digest[1]! } };
  }

  async refreshToken(connection: ProviderRef) {
    return {
      accessTokenCiphertext: derived('tiktok-ct-access', connection.externalId),
      refreshTokenCiphertext: derived('tiktok-ct-refresh', connection.externalId),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    };
  }
}
