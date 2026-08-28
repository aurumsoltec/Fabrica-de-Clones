import type { SocialPlatform } from '@vyra/contracts';

/**
 * `social-connections` (module 14, `architecture.md` §4) — OAuth acquisition
 * only (P13.02). Distinct from `PublishingProvider` (`packages/providers`,
 * P13.07/P13.08): that port publishes and refreshes an *established*
 * connection; this one is how a connection comes to exist. It is not a
 * `packages/providers` port because it never leaves this epic's mock scope —
 * a real authorization-code exchange is a browser redirect flow the Portal
 * (P15, NG4) drives, not a server-to-server call `PROVIDER_MODE=live` would
 * ever route through the provider-adapter seam.
 */

export interface OAuthExchangeResult {
  externalAccountRef: string;
  accessToken: string;
  refreshToken?: string;
  expiresInSeconds: number;
}

export interface SocialOAuthTransport {
  authorizationUrl(input: { platform: SocialPlatform; state: string; scopes: string[] }): string;
  exchangeCode(input: { platform: SocialPlatform; code: string }): Promise<OAuthExchangeResult>;
}

export const SOCIAL_OAUTH_TRANSPORT = Symbol('SOCIAL_OAUTH_TRANSPORT');
export const SOCIAL_CONNECTIONS_CONFIG = Symbol('SOCIAL_CONNECTIONS_CONFIG');

export interface SocialConnectionsConfig {
  /** AES-256-GCM key for token ciphertext (P13.02 AC-3, FF-10). Never logged. */
  tokenEncryptionKey: Buffer;
  /** HMAC key for the OAuth `state` binding (P13.02 AC-1). Never logged. */
  oauthStateSigningKey: Buffer;
  oauthStateMaxAgeMs: number;
  /** AC-4 — "resolved from configuration, not hardcoded." */
  scopesByPlatform: Record<SocialPlatform, string[]>;
}
