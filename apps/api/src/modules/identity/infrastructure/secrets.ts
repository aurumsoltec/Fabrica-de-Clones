import { createHash } from 'node:crypto';
import type { SecretResolver } from '@vyra/config';
import type { IdentitySecrets } from '../application/identity-config';

/**
 * Resolves the `identity` module's two signing/encryption keys through
 * `SecretResolver` (ADR-0022, P4.11) — never a literal, never a direct
 * `process.env` read (FF-14).
 *
 * Each resolved value is hashed to a fixed 32-byte key with SHA-256 rather
 * than used as raw bytes: AES-256-GCM (P3.03's MFA cipher) requires exactly
 * 32 bytes, and `SecretResolver`'s mock-mode value has no particular length
 * or byte distribution to rely on. HMAC (P3.05's CSRF token) does not require
 * a fixed length, but hashing it too keeps one derivation rule for both
 * rather than two.
 */
export async function resolveIdentitySecrets(resolver: SecretResolver): Promise<IdentitySecrets> {
  const [csrf, mfa] = await Promise.all([
    resolver.resolve('csrf-signing-key'),
    resolver.resolve('mfa-encryption-key'),
  ]);
  return {
    csrfSigningKey: createHash('sha256').update(csrf.reveal(), 'utf8').digest(),
    mfaEncryptionKey: createHash('sha256').update(mfa.reveal(), 'utf8').digest(),
  };
}
