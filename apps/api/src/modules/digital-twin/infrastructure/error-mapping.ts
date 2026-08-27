import type { ErrorCode } from '@vyra/contracts';
import { AppError } from '../../../common/errors/app-error';
import {
  ConsentNotActiveError,
  InvalidTwinTransitionError,
  TwinAlreadyExistsForTenantError,
  TwinNotFoundError,
} from '../domain/errors';

function throwCode(code: ErrorCode): never {
  throw new AppError(code);
}

export function mapTwinError(error: unknown): never {
  if (error instanceof TwinNotFoundError) throw AppError.notFound();
  if (error instanceof ConsentNotActiveError) throwCode('consent_revoked');
  if (error instanceof TwinAlreadyExistsForTenantError) throwCode('conflict');
  if (error instanceof InvalidTwinTransitionError) throwCode('state_transition_not_allowed');
  throw error;
}
