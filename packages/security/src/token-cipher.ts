import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Social OAuth token encryption at rest — `security-architecture.md` §5
 * (P13.02, P13.11, FF-10, I-SP1).
 *
 * "Envelope encryption: a KMS CMK wraps a per-tenant data key; tokens are
 * encrypted with AES-256-GCM using that data key. Only ciphertext is
 * stored." The KMS-wrapped per-tenant data key is a live-AWS concern (P17,
 * ADR-0022's "no live Secrets Manager backend exists yet"); the AES-256-GCM
 * envelope shape here — the same one `packages/security/src/mfa-cipher.ts`
 * already uses for `user.mfa_secret_encrypted` — is what makes the
 * ciphertext-only column structurally correct regardless of which backend
 * eventually wraps the data key that resolves `key` below.
 */

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const KEY_BYTES = 32;
const TAG_BYTES = 16;

export class InvalidTokenKeyError extends Error {
  constructor() {
    super(`Social token encryption key must be exactly ${KEY_BYTES} bytes.`);
    this.name = 'InvalidTokenKeyError';
  }
}

export class TokenDecryptionError extends Error {
  constructor() {
    super('Social token could not be decrypted (tampered, truncated, or wrong key).');
    this.name = 'TokenDecryptionError';
  }
}

/** Encrypt an OAuth access/refresh token for storage. `key` is the raw 32-byte AES key. */
export function encryptSocialToken(plaintextToken: string, key: Buffer): Buffer {
  if (key.length !== KEY_BYTES) throw new InvalidTokenKeyError();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintextToken, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  // Layout: iv (12) || tag (16) || ciphertext — fixed-width prefix, no
  // delimiter to parse, mirroring mfa-cipher.ts exactly.
  return Buffer.concat([iv, tag, ciphertext]);
}

/** AC-3 (P13.02) — "decryption happens in the worker at call time"; the caller never logs the result (FF-20). */
export function decryptSocialToken(stored: Buffer, key: Buffer): string {
  if (key.length !== KEY_BYTES) throw new InvalidTokenKeyError();
  if (stored.length < IV_BYTES + TAG_BYTES) throw new TokenDecryptionError();

  const iv = stored.subarray(0, IV_BYTES);
  const tag = stored.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const ciphertext = stored.subarray(IV_BYTES + TAG_BYTES);

  try {
    const decipher = createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw new TokenDecryptionError();
  }
}
