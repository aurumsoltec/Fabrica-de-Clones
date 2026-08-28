import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { RESOLVED_SESSION_REQUEST_KEY, type GuardedRequest } from './session.guard';

/**
 * Injects the `ResolvedSession` `SessionGuard` already resolved for this
 * request. Only valid on a route guarded `authenticated` — `SessionGuard`
 * runs first (bound before this in every controller) and would already have
 * thrown for a `public` route with no session.
 */
export const CurrentSession = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  const request = ctx.switchToHttp().getRequest<GuardedRequest>();
  return request[RESOLVED_SESSION_REQUEST_KEY];
});
