import { AppError } from '../../../common/errors/app-error';
import {
  ContentItemNotFoundError,
  ContentRequestNotFoundError,
  ScriptLockHeldError,
  ScriptNotEditableError,
  ScriptNotFoundError,
} from '../domain/errors';

export function mapContentError(error: unknown): never {
  if (error instanceof ContentRequestNotFoundError) throw AppError.notFound();
  if (error instanceof ContentItemNotFoundError) throw AppError.notFound();
  if (error instanceof ScriptNotFoundError) throw AppError.notFound();
  if (error instanceof ScriptNotEditableError) {
    throw new AppError('state_transition_not_allowed', { detail: `content_item is in ${error.state}` });
  }
  if (error instanceof ScriptLockHeldError) {
    throw new AppError('conflict', { detail: `script lock is held by ${error.heldBy}` });
  }
  throw error;
}
