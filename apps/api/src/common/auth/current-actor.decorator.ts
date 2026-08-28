import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Role } from '@vyra/security';

/**
 * Mirrors `modules/identity/infrastructure/session.guard.ts`'s
 * `RESOLVED_SESSION_REQUEST_KEY` — the well-known request property
 * `SessionGuard` (bound globally as `APP_GUARD`, `identity.module.ts`)
 * populates for every authenticated route.
 *
 * Declared here, in `common/` rather than re-imported from `identity/`,
 * because no module may import another module's `infrastructure/`
 * internals (architecture.md §4.1 rule 2) — `identity`'s own
 * `CurrentSession` decorator stays module-local and richer (the full
 * `ResolvedSession`, including `UserRecord`/`SessionRecord`); this is the
 * minimal, cross-module-safe read of the same request object every other
 * module needs (P5's governance/digital-twin/voice-identity controllers).
 */
export const RESOLVED_SESSION_REQUEST_KEY = 'vyraResolvedSession';

export interface CurrentActor {
  userId: string;
  type: 'portal' | 'internal';
  /** The portal session's tenant, or `null` for an internal session. */
  tenantId: string | null;
  roles: readonly Role[];
  /**
   * The session's stable, already-hashed identifier (`SessionRecord.hash` —
   * SHA-256 of the raw token, never the token itself). P13.02 AC-1 binds the
   * OAuth `state` parameter to this rather than to the raw session token,
   * the same non-reversible handle `identity` itself uses everywhere it
   * needs to name "this session" without holding a value that could
   * reconstruct it.
   */
  sessionId: string;
}

interface ResolvedSessionShape {
  user: { id: string; type: 'portal' | 'internal' };
  session: { tenantId: string | null; hash: string };
  roles: readonly Role[];
}

interface RequestWithActor {
  [RESOLVED_SESSION_REQUEST_KEY]?: ResolvedSessionShape;
}

/**
 * Injects the caller's resolved identity for a route guarded `authenticated`.
 * `SessionGuard` runs first (global `APP_GUARD`) and would already have
 * thrown for a route with no valid session, so this only ever reads a
 * populated value on a reachable request.
 */
export const CurrentActor = createParamDecorator((_: unknown, ctx: ExecutionContext): CurrentActor => {
  const request = ctx.switchToHttp().getRequest<RequestWithActor>();
  const resolved = request[RESOLVED_SESSION_REQUEST_KEY];
  if (!resolved) {
    throw new Error('CurrentActor used on a route with no resolved session — check the @Guard declaration.');
  }
  return {
    userId: resolved.user.id,
    type: resolved.user.type,
    tenantId: resolved.session.tenantId,
    roles: resolved.roles,
    sessionId: resolved.session.hash,
  };
});
