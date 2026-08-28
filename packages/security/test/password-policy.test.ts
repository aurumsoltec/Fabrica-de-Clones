import { describe, expect, it } from 'vitest';
import { checkPasswordPolicy, isPasswordPolicyCompliant, type PasswordPolicy } from '../src/password-policy';

const POLICY: PasswordPolicy = {
  minLength: 12,
  maxLength: 128,
  requireSymbol: true,
  requireMixedCase: true,
  requireDigit: true,
};

describe('checkPasswordPolicy (P3.01 AC-4 — thresholds are configuration)', () => {
  it('accepts a password meeting every rule', () => {
    expect(checkPasswordPolicy('Correct-Horse9', POLICY)).toEqual([]);
    expect(isPasswordPolicyCompliant('Correct-Horse9', POLICY)).toBe(true);
  });

  it('rejects a password shorter than the configured minimum', () => {
    const violations = checkPasswordPolicy('Ab1!', POLICY);
    expect(violations.map((v) => v.rule)).toContain('too_short');
  });

  it('rejects a password longer than the configured maximum', () => {
    const long = `Aa1!${'x'.repeat(200)}`;
    expect(checkPasswordPolicy(long, POLICY).map((v) => v.rule)).toContain('too_long');
  });

  it('rejects a password with no symbol when required', () => {
    expect(checkPasswordPolicy('CorrectHorse9', POLICY).map((v) => v.rule)).toContain('missing_symbol');
  });

  it('rejects a password with only one case when mixed case is required', () => {
    expect(checkPasswordPolicy('correct-horse-9', POLICY).map((v) => v.rule)).toContain(
      'missing_mixed_case',
    );
  });

  it('rejects a password with no digit when required', () => {
    expect(checkPasswordPolicy('Correct-Horse!', POLICY).map((v) => v.rule)).toContain('missing_digit');
  });

  it('a different (looser) configured policy accepts what the stricter one rejects', () => {
    const loose: PasswordPolicy = {
      minLength: 4,
      maxLength: 128,
      requireSymbol: false,
      requireMixedCase: false,
      requireDigit: false,
    };
    expect(isPasswordPolicyCompliant('abcd', loose)).toBe(true);
    expect(isPasswordPolicyCompliant('abcd', POLICY)).toBe(false);
  });

  it('never echoes the password in a violation message', () => {
    const secret = 'unmistakable-plaintext-marker-9f3a';
    const violations = checkPasswordPolicy(secret, { ...POLICY, minLength: 999 });
    for (const v of violations) expect(v.message).not.toContain(secret);
  });
});
