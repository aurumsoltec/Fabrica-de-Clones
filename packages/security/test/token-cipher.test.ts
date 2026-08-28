import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  InvalidTokenKeyError,
  TokenDecryptionError,
  decryptSocialToken,
  encryptSocialToken,
} from '../src/token-cipher';

/** P13.02 AC-3, P13.11 (FF-10) — social OAuth tokens encrypted at rest. */

const KEY = randomBytes(32);

describe('encryptSocialToken / decryptSocialToken', () => {
  it('round-trips an access token', () => {
    // Synthetic, obviously-fake fixture — never a real credential. ff19:allow
    const token = 'FIXTURE-ACCESS-TOKEN-NOT-REAL-8f3a1c';
    const ciphertext = encryptSocialToken(token, KEY);
    expect(decryptSocialToken(ciphertext, KEY)).toBe(token);
  });

  it('the stored ciphertext never contains the plaintext token', () => {
    // Synthetic, obviously-fake fixture — never a real credential. ff19:allow
    const token = 'PLAINTEXT-MARKER-NOT-A-REAL-CREDENTIAL-Q7Z';
    const ciphertext = encryptSocialToken(token, KEY);
    expect(ciphertext.toString('utf8')).not.toContain(token);
    expect(ciphertext.toString('base64')).not.toContain(token);
  });

  it('produces different ciphertext for the same token each call (random IV)', () => {
    const token = 'same-token-both-calls';
    const a = encryptSocialToken(token, KEY);
    const b = encryptSocialToken(token, KEY);
    expect(a.equals(b)).toBe(false);
  });

  it('fails closed on the wrong key rather than returning garbage', () => {
    const token = 'a-refresh-token';
    const ciphertext = encryptSocialToken(token, KEY);
    const wrongKey = randomBytes(32);
    expect(() => decryptSocialToken(ciphertext, wrongKey)).toThrow(TokenDecryptionError);
  });

  it('fails closed on a truncated/tampered blob', () => {
    const token = 'a-refresh-token';
    const ciphertext = encryptSocialToken(token, KEY);
    const tampered = Buffer.from(ciphertext);
    tampered[tampered.length - 1] = tampered[tampered.length - 1]! ^ 0xff;
    expect(() => decryptSocialToken(tampered, KEY)).toThrow(TokenDecryptionError);
  });

  it('rejects a key of the wrong length', () => {
    expect(() => encryptSocialToken('x', Buffer.alloc(16))).toThrow(InvalidTokenKeyError);
    expect(() => decryptSocialToken(Buffer.alloc(40), Buffer.alloc(16))).toThrow(InvalidTokenKeyError);
  });
});
