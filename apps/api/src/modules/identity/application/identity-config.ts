import type {
  Argon2Params,
  FixedWindowRateLimiter,
  LockoutConfig,
  PasswordPolicy,
  TotpConfig,
} from '@vyra/security';
import type { SessionTimeouts } from '../domain/session-policy';

/**
 * The configuration bundle the `identity` module's use cases depend on.
 *
 * Assembled once in `identity.module.ts` from `packages/config`'s parsed
 * `ApiConfig` plus resolved secrets (P3.01 AC-1, P3.04 AC-1/AC-2: every
 * threshold here is configuration, never a literal in a use case).
 */
export interface IdentityConfig {
  argon2: Argon2Params;
  passwordPolicy: PasswordPolicy;
  sessionTimeouts: SessionTimeouts;
  lockout: LockoutConfig;
  totp: TotpConfig;
  /** HMAC key for the CSRF synchroniser token (P3.05). Never logged. */
  csrfSecret: Buffer;
  /** AES-256-GCM key for MFA secret encryption at rest (P3.03 AC-1). Never logged. */
  mfaEncryptionKey: Buffer;
  /** api-contracts.md §8 — per-IP and per-account limiters on auth endpoints. */
  rateLimiters: {
    perIp: FixedWindowRateLimiter;
    perAccount: FixedWindowRateLimiter;
  };
}

export const IDENTITY_CONFIG = Symbol('IDENTITY_CONFIG');

export interface IdentitySecrets {
  /** HMAC key for the CSRF synchroniser token — SecretResolver, P3.05. */
  csrfSigningKey: Buffer;
  /** AES-256-GCM key for MFA secret encryption — SecretResolver, P3.03 AC-1. */
  mfaEncryptionKey: Buffer;
}
