import type { ErrorCode } from '@vyra/contracts';
import { AppError } from '../../../common/errors/app-error';
import {
  ConsentNotActiveError,
  InvalidVoiceCloneTransitionError,
  VerificationNotConfirmedError,
  VoiceCloneNotFoundError,
} from '../domain/errors';

function throwCode(code: ErrorCode): never {
  throw new AppError(code);
}

export function mapVoiceCloneError(error: unknown): never {
  if (error instanceof VoiceCloneNotFoundError) throw AppError.notFound();
  if (error instanceof ConsentNotActiveError) throwCode('consent_revoked');
  if (error instanceof InvalidVoiceCloneTransitionError) throwCode('state_transition_not_allowed');
  if (error instanceof VerificationNotConfirmedError) throwCode('state_transition_not_allowed');
  throw error;
}
