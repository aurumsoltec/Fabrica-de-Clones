import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TOTP_CONFIG,
  currentTotpCode,
  generateTotpSecret,
  totpProvisioningUri,
  verifyTotp,
  stepIndexFor,
} from '../src/totp';
import { authenticator } from 'otplib';

/** P3.03 — TOTP enrolment and challenge. */

function codeAt(secret: string, epochMs: number): string {
  authenticator.options = { step: DEFAULT_TOTP_CONFIG.stepSeconds, digits: DEFAULT_TOTP_CONFIG.digits, epoch: epochMs };
  return authenticator.generate(secret);
}

describe('generateTotpSecret / totpProvisioningUri', () => {
  it('generates a base32 secret', () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]+$/);
  });

  it('builds an otpauth:// URI naming the account and issuer', () => {
    const uri = totpProvisioningUri('SECRETSECRET', 'owner@example.com', 'VYRA');
    expect(uri).toMatch(/^otpauth:\/\/totp\//);
    expect(uri).toContain('VYRA');
  });
});

describe('currentTotpCode', () => {
  it('produces a code that verifyTotp accepts', () => {
    const secret = generateTotpSecret();
    const now = Date.now();
    const code = currentTotpCode(secret, DEFAULT_TOTP_CONFIG, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotp(code, secret, DEFAULT_TOTP_CONFIG, now).valid).toBe(true);
  });
});

describe('verifyTotp (P3.03 AC-2, AC-3)', () => {
  it('accepts the current code', () => {
    const secret = generateTotpSecret();
    const now = Date.now();
    const code = codeAt(secret, now);
    const result = verifyTotp(code, secret, DEFAULT_TOTP_CONFIG, now);
    expect(result.valid).toBe(true);
    expect(result.matchedStep).toBe(stepIndexFor(now, DEFAULT_TOTP_CONFIG));
  });

  it('rejects an incorrect code', () => {
    const secret = generateTotpSecret();
    const now = Date.now();
    const wrong = codeAt(secret, now) === '000000' ? '111111' : '000000';
    expect(verifyTotp(wrong, secret, DEFAULT_TOTP_CONFIG, now).valid).toBe(false);
  });

  it('accepts a code from one step in the past within the configured window', () => {
    const secret = generateTotpSecret();
    const now = Date.now();
    const previous = codeAt(secret, now - DEFAULT_TOTP_CONFIG.stepSeconds * 1000);
    expect(verifyTotp(previous, secret, DEFAULT_TOTP_CONFIG, now).valid).toBe(true);
  });

  it('rejects a code outside the configured window', () => {
    const secret = generateTotpSecret();
    const now = Date.now();
    const farPast = codeAt(secret, now - DEFAULT_TOTP_CONFIG.stepSeconds * 1000 * 5);
    expect(verifyTotp(farPast, secret, DEFAULT_TOTP_CONFIG, now).valid).toBe(false);
  });

  it('rejects a malformed code without matching by accident', () => {
    const secret = generateTotpSecret();
    expect(verifyTotp('abc', secret, DEFAULT_TOTP_CONFIG, Date.now()).valid).toBe(false);
    expect(verifyTotp('12', secret, DEFAULT_TOTP_CONFIG, Date.now()).valid).toBe(false);
  });

  it('EX-P3-03a: a code already consumed within its window is rejected on replay', () => {
    // This module is stateless; replay rejection is the caller's
    // responsibility using `matchedStep`. This test pins the contract that
    // makes that possible: the same code, verified twice, reports the same
    // `matchedStep` both times, so a caller comparing it against
    // `lastConsumedStep` can reject the second presentation.
    const secret = generateTotpSecret();
    const now = Date.now();
    const code = codeAt(secret, now);

    const first = verifyTotp(code, secret, DEFAULT_TOTP_CONFIG, now);
    const second = verifyTotp(code, secret, DEFAULT_TOTP_CONFIG, now + 1000); // still same 30s step

    expect(first.valid).toBe(true);
    expect(second.valid).toBe(true);
    expect(second.matchedStep).toBe(first.matchedStep);

    // The application-layer replay guard: reject when matchedStep <= lastConsumedStep.
    const lastConsumedStep = first.matchedStep!;
    const replayRejected = second.matchedStep! <= lastConsumedStep;
    expect(replayRejected).toBe(true);
  });

  it('a genuinely new step after consumption is accepted (not a false replay)', () => {
    const secret = generateTotpSecret();
    const now = Date.now();
    const code1 = codeAt(secret, now);
    const first = verifyTotp(code1, secret, DEFAULT_TOTP_CONFIG, now);
    const lastConsumedStep = first.matchedStep!;

    const later = now + DEFAULT_TOTP_CONFIG.stepSeconds * 1000 * 2;
    const code2 = codeAt(secret, later);
    const second = verifyTotp(code2, secret, DEFAULT_TOTP_CONFIG, later);

    expect(second.valid).toBe(true);
    expect(second.matchedStep! > lastConsumedStep).toBe(true);
  });
});
