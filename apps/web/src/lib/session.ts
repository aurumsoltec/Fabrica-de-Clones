import 'server-only';

/**
 * Session resolution (P15.02/P15.03) — `apps/web` never decides who a
 * session belongs to itself. It re-fetches the resolved session from the
 * real `apps/api` on every request (`GET /api/v1/auth/session`), forwarding
 * whatever `Cookie` header the incoming request carried. This file has no
 * `@vyra/contracts`/`@vyra/security` import (apps/web's `allowedDependencies`
 * forbids both) — the response shape is duck-typed and defensively checked,
 * not trusted as a typed contract.
 *
 * Cookie names mirror `apps/api/src/modules/identity/infrastructure/
 * cookies.ts` (`SESSION_COOKIE_NAME`, `CSRF_COOKIE_NAME`) as string literals
 * rather than an import, the same way `routeGuard` duck-types
 * `RouteGuardSpec` (`scripts/fitness/lib/route-manifest.mjs`'s comment).
 */
export const SESSION_COOKIE_NAME = 'vyra_session';
export const CSRF_COOKIE_NAME = 'vyra_csrf';

/**
 * The explicit-choice step of PX §4.6's theme order ("explicit user choice
 * -> prefers-color-scheme -> dark"). P15.01 AC-2 calls this "resolved from
 * the user profile", but NG4 forbids this epic adding a new API
 * resource/field, and no such field exists anywhere in `packages/contracts`
 * or the database schema — there is no user-profile theme column to read.
 * A plain cookie is the mechanism that is both genuinely server-resolved
 * (read in the root layout before first paint, so there is no flash the way
 * a `localStorage` read after hydration would cause) and adds no backend
 * surface. Not `HttpOnly`: it carries no secret, and `next/headers`'
 * `cookies()` reads it identically either way.
 */
export const THEME_COOKIE_NAME = 'vyra_theme';

/**
 * P21.02 AC-5/AC-6 — the onboarding completion hero (§30.4) "appears once,
 * is not repeatable, and is never re-shown". There is no server-side field
 * for this (NG1: no new API resource) and no user-profile flag exists to
 * read one from, so — same reasoning as `THEME_COOKIE_NAME` above — a plain
 * cookie is the mechanism: genuinely durable across visits, adds no backend
 * surface. Not a secret, not `HttpOnly`.
 */
export const ONBOARDING_COMPLETION_SEEN_COOKIE_NAME = 'vyra_onboarding_seen';

/**
 * P22.01 AC-2 — the persistent Studio client-scope cookie. Not a credential
 * (ADR-0036's P15.15 audit note applies identically here): it only names
 * *which* tenant's data a scoped screen defaults to when the URL itself
 * carries no `tenantId`; the real authorization boundary stays the RBAC role
 * guard plus each request's own explicit, server-validated `tenantId`. Not
 * `HttpOnly` for the same reason `THEME_COOKIE_NAME` above is not: it carries
 * no secret and the one client component that writes it needs to read it back
 * without a round trip.
 */
export const STUDIO_SCOPE_COOKIE_NAME = 'vyra_studio_scope';

/** Server-side read of the persisted Studio client scope, for a page whose own URL carries no explicit `tenantId` (AC-2's "impossible to lose"). */
export async function readStudioClientScope(): Promise<string | undefined> {
  const { cookies } = await import('next/headers');
  const jar = await cookies();
  return jar.get(STUDIO_SCOPE_COOKIE_NAME)?.value || undefined;
}

/** The `Role` union (`packages/contracts/src/auth/roles.ts`), duplicated as literals for the same reason. */
export const INTERNAL_ROLES = [
  'SUPER_ADMIN',
  'ADMIN',
  'OPERATIONS_MANAGER',
  'CONTENT_STRATEGIST',
  'QA_REVIEWER',
  'PUBLISHER',
] as const;
export const TENANT_ROLES = ['portal_user', 'identity_owner'] as const;
export type Role = (typeof INTERNAL_ROLES)[number] | (typeof TENANT_ROLES)[number];

export interface SessionInfo {
  readonly userId: string;
  readonly tenantId: string | null;
  readonly email: string;
  readonly role: Role;
  readonly mfaVerified: boolean;
  readonly issuedAt: string;
  readonly expiresAt: string;
}

function isSessionInfo(value: unknown): value is SessionInfo {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.userId === 'string' &&
    (typeof v.tenantId === 'string' || v.tenantId === null) &&
    typeof v.email === 'string' &&
    typeof v.role === 'string' &&
    typeof v.mfaVerified === 'boolean' &&
    typeof v.issuedAt === 'string' &&
    typeof v.expiresAt === 'string'
  );
}

function apiBaseUrl(): string {
  return process.env.API_INTERNAL_URL ?? 'http://localhost:3000';
}

/**
 * Resolve the caller's session from a raw `Cookie` header value. Callable
 * from `middleware.ts` (`NextRequest.headers.get('cookie')`, synchronous,
 * Edge-compatible) and from Server Components/Route Handlers alike — neither
 * ever trusts a client-supplied role or tenant id, only what `apps/api`
 * returns for the cookie it was actually given.
 *
 * Returns `null` for "no session" (no cookie, expired, revoked, or any
 * network/parse failure) — every caller treats that identically to
 * unauthenticated, never distinguishing why server-side (api-contracts.md's
 * `unauthenticated` stable code carries the distinction, not this layer).
 */
export async function resolveSession(cookieHeader: string | null): Promise<SessionInfo | null> {
  if (!cookieHeader) return null;
  try {
    const response = await fetch(`${apiBaseUrl()}/api/v1/auth/session`, {
      headers: { cookie: cookieHeader },
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    return isSessionInfo(body) ? body : null;
  } catch {
    return null;
  }
}

/** Reads the same theme cookie the root layout resolves `data-theme` from, for route-group layouts to pass to `SurfaceShell` as the account menu's initial value. */
export async function readInitialTheme(): Promise<'dark' | 'light' | undefined> {
  const { cookies } = await import('next/headers');
  const jar = await cookies();
  const value = jar.get(THEME_COOKIE_NAME)?.value;
  return value === 'dark' || value === 'light' ? value : undefined;
}

/** Convenience for Server Components/Route Handlers: reads the incoming request's own cookies. */
export async function getSession(): Promise<SessionInfo | null> {
  const { cookies } = await import('next/headers');
  const jar = await cookies();
  const header = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
  return resolveSession(header || null);
}

/** `MFA_MANDATORY_ROLES` (`packages/security/src/roles.ts`), duplicated for the same reason as `Role` above. */
export function isMfaMandatory(role: Role): boolean {
  return role === 'SUPER_ADMIN' || role === 'ADMIN';
}

export function surfaceForRole(role: Role): 'portal' | 'studio' | 'control' {
  if (role === 'portal_user' || role === 'identity_owner') return 'portal';
  if (role === 'SUPER_ADMIN' || role === 'ADMIN') return 'control';
  return 'studio';
}
