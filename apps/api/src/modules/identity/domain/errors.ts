/**
 * Domain errors for the `identity` module (architecture.md §4, module 1).
 *
 * These carry no HTTP shape — the infrastructure/http layer maps each to an
 * `AppError` (a stable `api-contracts.md` §1.1 code). Kept distinct so a
 * use-case's intent is legible without reading the HTTP mapping, and so unit
 * tests can assert on domain semantics without booting the HTTP pipeline.
 */

export class InvalidCredentialsError extends Error {
  constructor() {
    // Deliberately generic — security-architecture.md §1.2: "uniform timing
    // and identical responses for unknown-user vs wrong-password." A locked
    // account also throws this, not a distinct error (P3.04 AC-3).
    super('Invalid credentials.');
    this.name = 'InvalidCredentialsError';
  }
}

export class SessionInvalidError extends Error {
  constructor(reason: 'not_found' | 'revoked' | 'expired') {
    super(`Session is invalid (${reason}).`);
    this.name = 'SessionInvalidError';
    this.reason = reason;
  }
  readonly reason: 'not_found' | 'revoked' | 'expired';
}

export class MfaVerificationRequiredError extends Error {
  constructor() {
    super('This session has not completed MFA verification.');
    this.name = 'MfaVerificationRequiredError';
  }
}

export class MfaAlreadyEnrolledError extends Error {
  constructor() {
    super('MFA is already enrolled for this account.');
    this.name = 'MfaAlreadyEnrolledError';
  }
}

export class MfaNotEnrolledError extends Error {
  constructor() {
    super('No pending or active MFA enrolment exists for this account.');
    this.name = 'MfaNotEnrolledError';
  }
}

export class InvalidTotpCodeError extends Error {
  constructor() {
    super('The TOTP code is invalid or has already been used.');
    this.name = 'InvalidTotpCodeError';
  }
}

export class RateLimitedError extends Error {
  constructor() {
    super('Too many attempts.');
    this.name = 'RateLimitedError';
  }
}

export class PasswordPolicyError extends Error {
  constructor(public readonly violations: readonly { rule: string; message: string }[]) {
    super('Password does not meet the policy.');
    this.name = 'PasswordPolicyError';
  }
}

export class ForbiddenRoleError extends Error {
  constructor() {
    super('This role may not perform the requested action.');
    this.name = 'ForbiddenRoleError';
  }
}

export class ObjectScopeMismatchError extends Error {
  constructor() {
    // Rendered as 404, never 403 — api-contracts.md §2, existence disclosure.
    // Covers both tenant-scope (a resource in another tenant) and the
    // equivalent user-scope case (a session belonging to someone else).
    super('The requested object does not belong to the caller.');
    this.name = 'ObjectScopeMismatchError';
  }
}

export class NotFoundDomainError extends Error {
  constructor(subject: string) {
    super(`${subject} not found.`);
    this.name = 'NotFoundDomainError';
  }
}
