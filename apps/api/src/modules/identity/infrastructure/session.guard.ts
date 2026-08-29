import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { RouteGuardSpec } from '@vyra/security';
import { AppError } from '../../../common/errors/app-error';
import { SessionInvalidError } from '../domain/errors';
import { SessionService, type ResolvedSession } from '../application/session.service';
import { readSessionCookie } from './cookies';
import { ROUTE_GUARD_KEY } from '../../../common/guards/route-guard.decorator';

/**
 * The single runtime enforcement point for every route's `@Guard(...)`
 * declaration (`security-architecture.md` §2: "evaluation is server-side in
 * the application layer, before the handler body", FF-17).
 *
 * A route with **no** `@Guard` metadata is denied — not "allowed by default":
 * FF-17 makes an unguarded route a build failure, and this is the matching
 * runtime failure mode, so the two never disagree about a route that somehow
 * reaches production without the check having run.
 */
export const RESOLVED_SESSION_REQUEST_KEY = 'vyraResolvedSession';

/**
 * Routes reachable while a session is pending MFA verification (P3.03).
 *
 * `session` (P24, real-browser finding) — `GET /auth/session` returning a
 * blanket `unauthenticated` for a pending-MFA session, the same response as
 * no session at all, left `apps/web`'s `middleware.ts` with no way to ever
 * observe `mfaVerified: false` and route to `/mfa/challenge`: every request
 * to that screen re-resolved the session, got the same 401, and bounced
 * straight back to `/login` — an infinite loop that made the whole
 * MFA-mandatory login flow (every SUPER_ADMIN/ADMIN) unreachable through the
 * real web app, invisible to both the API's own guard tests (call the
 * bootstrap-only routes directly) and `apps/web`'s middleware tests (mock
 * `resolveSession`'s return value rather than exercising the real API), and
 * caught only by a real browser attempting the real end-to-end flow.
 * `GET /session` is read-only and returns only the caller's own
 * already-partially-authenticated session metadata — no more than a
 * bootstrap action already discloses by succeeding at all.
 */
const MFA_BOOTSTRAP_ACTIONS = new Set(['mfa-enroll', 'mfa-confirm', 'mfa-challenge', 'logout', 'session']);

export interface GuardedRequest extends Request {
  [RESOLVED_SESSION_REQUEST_KEY]?: ResolvedSession;
}

@Injectable()
export class SessionGuard implements CanActivate {
  // Every constructor parameter is explicitly `@Inject`-ed, even the ones
  // that also have a class type Nest could otherwise resolve by reflection:
  // esbuild's `emitDecoratorMetadata` (the transform vitest/tsx use) does not
  // reliably emit `design:paramtypes` for a constructor that mixes decorated
  // and undecorated parameters, which crashes Nest's DI container hard at
  // boot rather than raising a catchable error. Explicit tokens sidestep
  // reflection entirely for every parameter, in every environment.
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const spec = this.reflector.getAllAndOverride<RouteGuardSpec | undefined>(ROUTE_GUARD_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // Fail closed: an undeclared route is exactly what FF-17 exists to make
    // unreachable at build time; at runtime it is simply denied.
    if (!spec) throw AppError.forbidden();

    if (spec.access === 'public') return true;

    const request = context.switchToHttp().getRequest<GuardedRequest>();
    const rawToken = readSessionCookie(request);
    if (!rawToken) throw new AppError('unauthenticated');

    let resolved: ResolvedSession;
    try {
      resolved = await this.sessions.resolveAndTouch(rawToken);
    } catch (error) {
      if (error instanceof SessionInvalidError) throw new AppError('unauthenticated');
      throw error;
    }

    // MFA gate (P3.02, P3.03): every route but the MFA bootstrap set and
    // logout requires a fully verified session, even though the session
    // already exists — I-ID2 is enforced for the *whole* session, which is a
    // strictly stronger guarantee than a per-route step-up.
    const routeName = routeNameOf(context);
    if (!resolved.session.mfaVerified && !MFA_BOOTSTRAP_ACTIONS.has(routeName)) {
      throw new AppError('unauthenticated');
    }

    if (spec.roles && spec.roles.length > 0) {
      const allowed = spec.roles.some((role) => resolved.roles.includes(role));
      if (!allowed) throw AppError.forbidden();
    }

    request[RESOLVED_SESSION_REQUEST_KEY] = resolved;
    return true;
  }
}

/**
 * A stable identifier for the MFA-bootstrap allowlist, independent of the
 * exact path string. Handler methods in this module are named to match
 * (`mfaEnroll`, `mfaConfirm`, `mfaChallenge`, `logout`).
 */
function routeNameOf(context: ExecutionContext): string {
  const handler = context.getHandler().name;
  switch (handler) {
    case 'mfaEnroll':
      return 'mfa-enroll';
    case 'mfaConfirm':
      return 'mfa-confirm';
    case 'mfaChallenge':
      return 'mfa-challenge';
    case 'logout':
      return 'logout';
    default:
      return handler;
  }
}
