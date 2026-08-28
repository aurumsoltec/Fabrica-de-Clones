import { AppError } from '../../../common/errors/app-error';
import { OAuthStateMismatchError } from '../application/social-connections.service';

export function mapSocialConnectionsError(error: unknown): never {
  // P13.02 verification gate — "class 13 coverage that the state parameter
  // binding rejects a mismatched callback": `forbidden`, the same code an
  // anti-forgery check anywhere else in the app renders as.
  if (error instanceof OAuthStateMismatchError) throw AppError.forbidden(error.message);
  throw error;
}
