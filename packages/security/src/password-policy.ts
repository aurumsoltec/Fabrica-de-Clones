/**
 * Server-side password policy — `security-architecture.md` §1, P3.01 AC-4.
 *
 * Thresholds are configuration (`packages/config`), never literals baked into
 * this function: the caller passes the policy in, so raising the minimum
 * length is a configuration change, not a code change.
 */

export interface PasswordPolicy {
  /** OWASP ASVS floor for a memory-hard-hashed credential. */
  minLength: number;
  maxLength: number;
  /** Require at least one character outside `[A-Za-z0-9]`. */
  requireSymbol: boolean;
  /** Require both an upper- and a lower-case letter. */
  requireMixedCase: boolean;
  /** Require at least one digit. */
  requireDigit: boolean;
}

export interface PasswordPolicyViolation {
  rule: 'too_short' | 'too_long' | 'missing_symbol' | 'missing_mixed_case' | 'missing_digit';
  message: string;
}

/**
 * Validate `password` against `policy`. Returns violations rather than
 * throwing — the caller decides how to render them (P3.01 AC-3: never echo the
 * password itself, only the rule that failed).
 */
export function checkPasswordPolicy(
  password: string,
  policy: PasswordPolicy,
): PasswordPolicyViolation[] {
  const violations: PasswordPolicyViolation[] = [];

  if (password.length < policy.minLength) {
    violations.push({
      rule: 'too_short',
      message: `password must be at least ${policy.minLength} characters`,
    });
  }
  if (password.length > policy.maxLength) {
    violations.push({
      rule: 'too_long',
      message: `password must be at most ${policy.maxLength} characters`,
    });
  }
  if (policy.requireSymbol && !/[^A-Za-z0-9]/.test(password)) {
    violations.push({ rule: 'missing_symbol', message: 'password must contain a symbol' });
  }
  if (policy.requireMixedCase && !(/[a-z]/.test(password) && /[A-Z]/.test(password))) {
    violations.push({
      rule: 'missing_mixed_case',
      message: 'password must contain both upper- and lower-case letters',
    });
  }
  if (policy.requireDigit && !/[0-9]/.test(password)) {
    violations.push({ rule: 'missing_digit', message: 'password must contain a digit' });
  }

  return violations;
}

export const isPasswordPolicyCompliant = (password: string, policy: PasswordPolicy): boolean =>
  checkPasswordPolicy(password, policy).length === 0;
