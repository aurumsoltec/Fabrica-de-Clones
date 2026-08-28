import type { ErrorCode } from '@vyra/contracts';
import { isProviderError } from '@vyra/providers';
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
  // `workflows-state-machines.md` §3 — provisioning -> failed on a terminal
  // provider error; the twin's own state already recorded this (service.ts),
  // this only decides the stable code the client sees.
  if (isProviderError(error)) throwCode('provider_unavailable');
  throw error;
}
