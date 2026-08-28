import { AppError } from '../../../common/errors/app-error';
import { ContentItemNotFoundError, ContentRequestNotFoundError, ScriptNotFoundError } from '../domain/errors';

export function mapContentError(error: unknown): never {
  if (error instanceof ContentRequestNotFoundError) throw AppError.notFound();
  if (error instanceof ContentItemNotFoundError) throw AppError.notFound();
  if (error instanceof ScriptNotFoundError) throw AppError.notFound();
  throw error;
}
