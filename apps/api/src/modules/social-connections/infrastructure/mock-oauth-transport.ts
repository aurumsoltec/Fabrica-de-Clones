import { createHash } from 'node:crypto';
import type { OAuthExchangeResult, SocialOAuthTransport } from '../domain/ports';

/**
 * `PROVIDER_MODE=mock` OAuth transport (NG4 — no live credential in this
 * epic). Deterministic (same shape as `packages/providers/src/mock/
 * adapters.ts`'s `derivedId`): the same authorization code always exchanges
 * to the same account/token fixture, which is what makes it usable as a
 * test oracle rather than merely a stand-in.
 */
export class MockSocialOAuthTransport implements SocialOAuthTransport {
  authorizationUrl(input: { platform: string; state: string; scopes: string[] }): string {
    const params = new URLSearchParams({
      platform: input.platform,
      state: input.state,
      scope: input.scopes.join(' '),
    });
    // `.invalid` is reserved by RFC 2606 and can never resolve — mirrors
    // MockStorageProvider's own host convention.
    return `https://oauth.mock.invalid/${input.platform}/authorize?${params.toString()}`;
  }

  async exchangeCode(input: { platform: string; code: string }): Promise<OAuthExchangeResult> {
    const digest = createHash('sha256').update(`${input.platform}:${input.code}`).digest('hex');
    return {
      externalAccountRef: `mock-account-${digest.slice(0, 16)}`,
      accessToken: `mock-access-${digest.slice(16, 32)}`,
      refreshToken: `mock-refresh-${digest.slice(32, 48)}`,
      expiresInSeconds: 60 * 60,
    };
  }
}
