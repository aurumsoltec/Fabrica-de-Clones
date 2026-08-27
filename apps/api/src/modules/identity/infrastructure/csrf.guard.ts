import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { isUnsafeMethod, verifyCsrfToken, type RouteGuardSpec } from '@vyra/security';
import { AppError } from '../../../common/errors/app-error';
import { IDENTITY_CONFIG, type IdentityConfig } from '../application/identity-config';
import { ROUTE_GUARD_KEY } from '../../../common/guards/route-guard.decorator';
import { RESOLVED_SESSION_REQUEST_KEY, type GuardedRequest } from './session.guard';

export const CSRF_HEADER = 'x-csrf-token';

/**
 * CSRF protection — `security-architecture.md` §1.3, P3.05.
 *
 * Runs after `SessionGuard` (binding order in `identity.module.ts`): it reads
 * the session `SessionGuard` already resolved and attached to the request, so
 * it never re-parses the cookie or hits the database itself.
 *
 * AC-2 — the exemption is explicit, not incidental: a `public` route (no
 * pre-existing session to forge a request against) and every safe method
 * (`GET`/`HEAD`/`OPTIONS`) are exempt by the two `return true` branches below;
 * everything else is checked.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  // See SessionGuard's constructor comment: every parameter is explicitly
  // `@Inject`-ed because esbuild's `emitDecoratorMetadata` does not reliably
  // emit `design:paramtypes` for a constructor mixing decorated and
  // undecorated parameters, which crashes Nest's DI container at boot.
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(IDENTITY_CONFIG) private readonly config: IdentityConfig,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const spec = this.reflector.getAllAndOverride<RouteGuardSpec | undefined>(ROUTE_GUARD_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!spec || spec.access === 'public') return true; // AC-2

    const request = context.switchToHttp().getRequest<GuardedRequest>();
    if (!isUnsafeMethod(request.method)) return true; // AC-2

    const session = request[RESOLVED_SESSION_REQUEST_KEY];
    // SessionGuard runs first and would already have thrown; this is
    // defence in depth against a future re-ordering, not the primary path.
    if (!session) throw new AppError('unauthenticated');

    const presented = request.headers[CSRF_HEADER];
    const token = Array.isArray(presented) ? presented[0] : presented;

    // AC-3 — missing or mismatched token: a stable deny, same code either way.
    if (!token || !verifyCsrfToken(token, session.session.hash, this.config.csrfSecret)) {
      throw AppError.forbidden();
    }

    return true;
  }
}
