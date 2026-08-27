import type { Role } from './roles';

/**
 * The route-guard declaration shape — `security-architecture.md` §2 and
 * `api-contracts.md` §2: "Every endpoint declares `(requiredRole |
 * requiredCapability, objectScope)`."
 *
 * This type is the payload every route in `apps/api` and every route handler
 * in `apps/web` must attach to itself (P3.07 AC-1). It is framework-free so it
 * can be shared between the NestJS decorator that enforces it at runtime and
 * the static analyzer that builds the route manifest for FF-17 (P3.07) and the
 * class 6 authorization matrix (P3.09) — neither needs to import NestJS to
 * reason about it.
 */

export type RouteAccess = 'public' | 'authenticated';

export interface RouteGuardSpec {
  /**
   * `public` — no session required (health checks, login itself).
   * `authenticated` — a valid, non-revoked, non-expired, MFA-cleared session is
   * required. Combine with `roles` to further restrict which roles may call it.
   */
  access: RouteAccess;

  /**
   * Roles allowed to call this route. Omitted or empty on an `authenticated`
   * route means "any authenticated role" (still never `public`: UI hiding is
   * never the mechanism, `security-architecture.md` §2).
   */
  roles?: readonly Role[];

  /**
   * The route re-requires a freshly MFA-verified session even though the
   * session as a whole may already be active — `security-architecture.md`
   * §1.1: role changes, consent revocation, usage adjustments, tenant status
   * changes. P3 satisfies this by requiring the *whole* session to be
   * MFA-verified before any non-MFA route is reachable (see
   * `apps/api/src/modules/identity/domain/session-policy.ts`), which is a
   * strictly stronger guarantee than a per-route step-up; routes that name
   * `requireMfa: true` document the requirement explicitly even though the
   * session-wide gate already enforces it.
   */
  requireMfa?: boolean;

  /**
   * The handler loads a tenant-owned object and must compare its `tenant_id`
   * to the session's tenant context, returning `404` (never `403`) on
   * mismatch — `api-contracts.md` §2, existence disclosure.
   */
  objectScope?: boolean;

  /** Free-text note read by the class 6 suite when a cell needs explaining. */
  note?: string;
}

export const publicRoute = (note?: string): RouteGuardSpec => ({
  access: 'public',
  ...(note !== undefined ? { note } : {}),
});

export const authenticatedRoute = (
  roles?: readonly Role[],
  extra?: Partial<Omit<RouteGuardSpec, 'access' | 'roles'>>,
): RouteGuardSpec => ({
  access: 'authenticated',
  ...(roles !== undefined ? { roles } : {}),
  ...extra,
});

/** One row of the machine-readable manifest FF-17 (P3.07) and class 6 (P3.09) consume. */
export interface ManifestRoute {
  /** HTTP method, upper-case. */
  method: string;
  /** Path as declared, e.g. `/api/v1/auth/login`. */
  path: string;
  /** Which surface this route belongs to. */
  surface: 'api' | 'web';
  /** Source file the route was discovered in, for diagnostics. */
  file: string;
  guard: RouteGuardSpec | null;
}
