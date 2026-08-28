import { createHash } from 'node:crypto';
import type { SecretResolver } from '@vyra/config';
import type { SocialPlatform } from '@vyra/contracts';

/**
 * Resolves `social-connections`' two signing/encryption keys through
 * `SecretResolver` (ADR-0022, P4.11) — never a literal, never a direct
 * `process.env` read (FF-14). Mirrors `identity/infrastructure/secrets.ts`
 * exactly: each resolved value is hashed to a fixed 32-byte key with
 * SHA-256, since `SecretResolver`'s mock-mode value has no particular
 * length to rely on and AES-256-GCM (`token-cipher.ts`) requires exactly 32.
 */
export interface SocialConnectionsSecrets {
  tokenEncryptionKey: Buffer;
  oauthStateSigningKey: Buffer;
}

export async function resolveSocialConnectionsSecrets(resolver: SecretResolver): Promise<SocialConnectionsSecrets> {
  const [tokenKey, stateKey] = await Promise.all([
    resolver.resolve('social-token-encryption-key'),
    resolver.resolve('oauth-state-signing-key'),
  ]);
  return {
    tokenEncryptionKey: createHash('sha256').update(tokenKey.reveal(), 'utf8').digest(),
    oauthStateSigningKey: createHash('sha256').update(stateKey.reveal(), 'utf8').digest(),
  };
}

/** P13.02 AC-4 — comma-separated scope names, split; empty until GATE-MT02 resolves. */
export function parseScopeList(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function scopesByPlatformFrom(config: {
  SOCIAL_OAUTH_SCOPES_INSTAGRAM: string;
  SOCIAL_OAUTH_SCOPES_FACEBOOK: string;
  SOCIAL_OAUTH_SCOPES_TIKTOK: string;
}): Record<SocialPlatform, string[]> {
  return {
    instagram: parseScopeList(config.SOCIAL_OAUTH_SCOPES_INSTAGRAM),
    facebook: parseScopeList(config.SOCIAL_OAUTH_SCOPES_FACEBOOK),
    tiktok: parseScopeList(config.SOCIAL_OAUTH_SCOPES_TIKTOK),
  };
}
