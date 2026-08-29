import { AppError } from '../../../common/errors/app-error';
import {
  ContentItemNotFoundError,
  ContentRequestNotFoundError,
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
  throw error;
}
