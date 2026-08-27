import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  InvalidMfaKeyError,
  MfaSecretDecryptionError,
  decryptMfaSecret,
  encryptMfaSecret,
} from '../src/mfa-cipher';

/** P3.03 AC-1 — MFA secret stored encrypted. */

const KEY = randomBytes(32);

describe('encryptMfaSecret / decryptMfaSecret', () => {
  it('round-trips a TOTP secret', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const ciphertext = encryptMfaSecret(secret, KEY);
    expect(decryptMfaSecret(ciphertext, KEY)).toBe(secret);
  });

  it('the stored ciphertext never contains the plaintext secret', () => {
    const secret = 'UNMISTAKABLE-SECRET-MARKER-Q7Z';
    const ciphertext = encryptMfaSecret(secret, KEY);
    expect(ciphertext.toString('utf8')).not.toContain(secret);
    expect(ciphertext.toString('base64')).not.toContain(secret);
  });

  it('produces different ciphertext for the same secret each call (random IV)', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const a = encryptMfaSecret(secret, KEY);
    const b = encryptMfaSecret(secret, KEY);
    expect(a.equals(b)).toBe(false);
  });

  it('fails closed on the wrong key rather than returning garbage', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const ciphertext = encryptMfaSecret(secret, KEY);
    const wrongKey = randomBytes(32);
    expect(() => decryptMfaSecret(ciphertext, wrongKey)).toThrow(MfaSecretDecryptionError);
  });

  it('fails closed on a truncated/tampered blob', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const ciphertext = encryptMfaSecret(secret, KEY);
    const tampered = Buffer.from(ciphertext);
    tampered[tampered.length - 1] = tampered[tampered.length - 1]! ^ 0xff;
    expect(() => decryptMfaSecret(tampered, KEY)).toThrow(MfaSecretDecryptionError);
  });

  it('rejects a key of the wrong length', () => {
    expect(() => encryptMfaSecret('x', Buffer.alloc(16))).toThrow(InvalidMfaKeyError);
    expect(() => decryptMfaSecret(Buffer.alloc(40), Buffer.alloc(16))).toThrow(InvalidMfaKeyError);
  });
});
