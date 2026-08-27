import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * MFA secret encryption at rest — `security-architecture.md` §1.1 and the
 * `user.mfa_secret_encrypted bytea` column (`database-schema.md` §3.1), P3.03
 * AC-1.
 *
 * AES-256-GCM, envelope-style: the key is resolved once at process start via
 * `SecretResolver` (`packages/config`, ADR-0022) and never touches this
 * module's source as a literal. The nonce is random per encryption and
 * prefixed to the ciphertext, so no nonce ever needs its own column.
 */

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const KEY_BYTES = 32;

export class InvalidMfaKeyError extends Error {
  constructor() {
    super(`MFA encryption key must be exactly ${KEY_BYTES} bytes.`);
    this.name = 'InvalidMfaKeyError';
  }
}

/** Encrypt a TOTP secret for storage. `key` is the raw 32-byte AES key. */
export function encryptMfaSecret(plaintextSecret: string, key: Buffer): Buffer {
  if (key.length !== KEY_BYTES) throw new InvalidMfaKeyError();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintextSecret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  // Layout: iv (12) || tag (16) || ciphertext. Fixed-width prefix, no delimiter
  // to parse — a malformed blob fails to decrypt rather than to parse.
  return Buffer.concat([iv, tag, ciphertext]);
}

export class MfaSecretDecryptionError extends Error {
  constructor() {
    super('MFA secret could not be decrypted (tampered, truncated, or wrong key).');
    this.name = 'MfaSecretDecryptionError';
  }
}

export function decryptMfaSecret(stored: Buffer, key: Buffer): string {
  if (key.length !== KEY_BYTES) throw new InvalidMfaKeyError();
  if (stored.length < IV_BYTES + 16) throw new MfaSecretDecryptionError();

  const iv = stored.subarray(0, IV_BYTES);
  const tag = stored.subarray(IV_BYTES, IV_BYTES + 16);
  const ciphertext = stored.subarray(IV_BYTES + 16);

  try {
    const decipher = createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw new MfaSecretDecryptionError();
  }
}
