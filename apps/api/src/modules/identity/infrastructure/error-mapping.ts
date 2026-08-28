import type { ErrorCode } from '@vyra/contracts';
import { AppError } from '../../../common/errors/app-error';
import {
  ForbiddenRoleError,
  InvalidCredentialsError,
  InvalidTotpCodeError,
  MfaAlreadyEnrolledError,
  MfaNotEnrolledError,
  MfaVerificationRequiredError,
  NotFoundDomainError,
  ObjectScopeMismatchError,
  PasswordPolicyError,
  RateLimitedError,
  SessionInvalidError,
} from '../domain/errors';

/**
 * Maps `identity` domain errors to the stable `api-contracts.md` §1.1 codes.
 * A domain error is a decision about *what happened*; this is the one place
 * that decides which stable code the client sees for it, so every controller
 * method agrees rather than picking a status ad hoc.
 *
 * Anything not recognised here is rethrown unchanged, so it reaches the
 * global `ProblemDetailsFilter` and renders as `internal_error` (ACR-001) —
 * the correct behaviour for a genuinely unexpected failure.
 */
/** Throws an `AppError` for a stable code typed against the canonical `ErrorCode` union. */
function throwCode(code: ErrorCode): never {
  throw new AppError(code);
}

export function mapIdentityError(error: unknown): never {
  if (
    error instanceof InvalidCredentialsError ||
    error instanceof SessionInvalidError ||
    error instanceof MfaVerificationRequiredError ||
    error instanceof InvalidTotpCodeError
  ) {
    throwCode('unauthenticated');
  }
  if (error instanceof RateLimitedError) throwCode('rate_limited');
  if (error instanceof ForbiddenRoleError) throw AppError.forbidden();
  if (error instanceof ObjectScopeMismatchError || error instanceof NotFoundDomainError) {
    throw AppError.notFound();
  }
  if (error instanceof MfaAlreadyEnrolledError || error instanceof MfaNotEnrolledError) {
    throwCode('conflict');
  }
  if (error instanceof PasswordPolicyError) {
    throw AppError.validationFailed(
      error.violations.map((v) => ({ pointer: '/password', reason: v.rule })),
    );
  }
  throw error;
}
