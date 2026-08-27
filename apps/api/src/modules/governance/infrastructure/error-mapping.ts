import type { ErrorCode } from '@vyra/contracts';
import { AppError } from '../../../common/errors/app-error';
import {
  ConsentInactiveError,
  ConsentNotFoundError,
  GenerationBlockedError,
  IdentityOwnerNotFoundError,
  NotIdentityOwnerError,
} from '../domain/errors';

function throwCode(code: ErrorCode): never {
  throw new AppError(code);
}

export function mapGovernanceError(error: unknown): never {
  if (error instanceof ConsentNotFoundError || error instanceof IdentityOwnerNotFoundError) {
    throw AppError.notFound();
  }
  if (error instanceof NotIdentityOwnerError) throw AppError.forbidden();
  if (error instanceof ConsentInactiveError || error instanceof GenerationBlockedError) {
    throwCode('consent_revoked');
  }
  throw error;
}
