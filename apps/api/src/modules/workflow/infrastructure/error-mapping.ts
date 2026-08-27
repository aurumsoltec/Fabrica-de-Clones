import { AppError } from '../../../common/errors/app-error';
import {
  ContentItemNotFoundError,
  TransitionActorDeniedError,
  TransitionNotFoundError,
  TransitionPreconditionFailedError,
  TransitionStateMismatchError,
} from '../domain/errors';
import { IdempotencyKeyConflictError } from '@vyra/database';

/** P8.08 AC-3 — a guard failure carries a specific stable code, never a generic denial. */
export function mapWorkflowError(error: unknown): never {
  if (error instanceof TransitionActorDeniedError) throw AppError.forbidden();
  if (error instanceof TransitionStateMismatchError) throw new AppError('state_transition_not_allowed');
  if (error instanceof TransitionPreconditionFailedError) throw new AppError(error.code, { detail: error.reason });
  if (error instanceof ContentItemNotFoundError) throw AppError.notFound();
  if (error instanceof TransitionNotFoundError) throw AppError.notFound();
  if (error instanceof IdempotencyKeyConflictError) throw new AppError('idempotency_key_reuse');
  throw error;
}
