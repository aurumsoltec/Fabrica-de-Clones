import { authenticator } from 'otplib';
import { randomBytes } from 'node:crypto';

/**
 * TOTP (RFC 6238) — `security-architecture.md` §1.1, P3.03.
 *
 * "TOTP (RFC 6238) with encrypted secret storage and single-use recovery
 * codes." Recovery-code policy is OQ-P3-01 and explicitly does not block this
 * story; this module implements enrolment and challenge only.
 *
 * Replay-safety (P3.03 AC-3) needs one bit of state per user — "the last step
 * index consumed" — which this framework-free module cannot own (it has no
 * persistence). It exposes the matched step index so the caller (the identity
 * module's application layer, backed by `user.mfa_last_used_step`) can reject
 * a code whose step index is not strictly greater than the last one consumed,
 * which is what makes a code unusable a second time even though it remains
 * numerically valid for the rest of its 30-second window.
 */

export interface TotpConfig {
  /** Time step in seconds. RFC 6238 default is 30. */
  stepSeconds: number;
  /** Number of steps of clock skew tolerated on either side. */
  windowSteps: number;
  digits: number;
}

export const DEFAULT_TOTP_CONFIG: TotpConfig = {
  stepSeconds: 30,
  windowSteps: 1,
  digits: 6,
};

/** A fresh base32 TOTP secret, suitable for `otpauth://` provisioning. */
export function generateTotpSecret(): string {
  return authenticator.generateSecret();
}

/** The step (HOTP counter) index a given millisecond instant falls in. */
export function stepIndexFor(epochMs: number, config: TotpConfig): number {
  return Math.floor(epochMs / 1000 / config.stepSeconds);
}

export interface TotpVerification {
  valid: boolean;
  /** The step index the accepted code matched, for replay tracking. Present only when `valid`. */
  matchedStep?: number;
}

/**
 * Generate the code for `secret` at exactly `epochMs`.
 *
 * `otplib`'s shared `authenticator` instance is reconfigured with an explicit
 * `epoch` and read back synchronously in the same tick, so concurrent callers
 * never observe one another's in-flight options (Node's single-threaded
 * execution model — no `await` runs between the write and the read below).
 */
function generateAt(secret: string, epochMs: number, config: TotpConfig): string {
  authenticator.options = {
    step: config.stepSeconds,
    digits: config.digits,
    epoch: epochMs,
  };
  return authenticator.generate(secret);
}

/**
 * The current code for `secret` — the counterpart to `verifyTotp`, used by an
 * authenticator app in production and by a test harness driving the
 * enrol/confirm/challenge flow without a real device.
 */
export function currentTotpCode(
  secret: string,
  config: TotpConfig = DEFAULT_TOTP_CONFIG,
  now: number = Date.now(),
): string {
  return generateAt(secret, now, config);
}

/**
 * Verify `code` against `secret`, honouring clock-skew `windowSteps`.
 *
 * Returns the matched step index rather than a plain boolean so the caller can
 * reject a resubmitted code whose step is not newer than `lastConsumedStep`
 * (P3.03 AC-3) — this function itself is stateless and always accepts a
 * numerically valid code, by design, so replay policy stays a single decision
 * point in the application layer rather than duplicated logic.
 */
export function verifyTotp(
  code: string,
  secret: string,
  config: TotpConfig = DEFAULT_TOTP_CONFIG,
  now: number = Date.now(),
): TotpVerification {
  if (!/^\d+$/.test(code) || code.length !== config.digits) return { valid: false };

  for (let offset = -config.windowSteps; offset <= config.windowSteps; offset += 1) {
    const candidateEpochMs = now + offset * config.stepSeconds * 1000;
    const candidate = generateAt(secret, candidateEpochMs, config);
    if (candidate === code) {
      return { valid: true, matchedStep: stepIndexFor(candidateEpochMs, config) };
    }
  }
  return { valid: false };
}

/** `otpauth://` URI for QR provisioning (P3.03 AC-1 — shown once at enrolment). */
export function totpProvisioningUri(secret: string, accountLabel: string, issuer: string): string {
  return authenticator.keyuri(accountLabel, issuer, secret);
}

/** A cryptographically random confirmation nonce, unrelated to the TOTP secret. */
export function randomEnrollmentId(): string {
  return randomBytes(16).toString('hex');
}
