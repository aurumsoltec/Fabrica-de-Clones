import { NextResponse, type NextRequest } from 'next/server';
import { resolveSession, surfaceForRole, type Role } from './lib/session';

/**
 * P15.02 — role-based surface routing, enforced server-side on every
 * navigation (security-architecture.md: "the web tier never trusts client
 * routing or hidden UI"). This is the one choke point every `/portal`,
 * `/studio`, `/control` request passes through before a route group's own
 * `layout.tsx` renders anything.
 *
 * Mirrors — but does not replace — `apps/api`'s own `SessionGuard`: this
 * middleware decides whether to render a screen at all; every data fetch a
 * screen then makes is independently authorized again by the real API
 * (defense in depth, C-14). A role this middleware does not recognise for a
 * surface never falls through to "allow" — the surface allowlists below are
 * exhaustive per `packages/ui`'s `PORTAL_IA`/`STUDIO_IA`/`CONTROL_IA`.
 */

/** No session required at all — mirrors `AuthController`'s `@Guard(publicRoute())` on `POST /auth/login`. */
const PUBLIC_PATHS = new Set(['/login']);

/**
 * Reachable on a session that exists but has not cleared MFA yet
 * (`SessionGuard`'s `MFA_BOOTSTRAP_ACTIONS`: `mfa-enroll`, `mfa-confirm`,
 * `mfa-challenge`, `logout` — this middleware has no logout screen, so only
 * the two MFA screens are listed here).
 */
const MFA_BOOTSTRAP_PATHS = new Set(['/mfa/enroll', '/mfa/challenge']);

/**
 * P15.20 — the one hand-maintained copy of `packages/ui`'s canonical
 * `PORTAL_ROLES`/`STUDIO_ROLES`/`CONTROL_ROLES` (`route-manifest.ts`).
 * Not imported directly: middleware runs on the Edge runtime, and
 * `@vyra/ui`'s barrel pulls in React component code this runtime is not
 * exercised against. Kept in sync by
 * `apps/web/test/route-manifest-consistency.test.ts`, which fails the build
 * the moment this literal and the canonical source disagree — this is the
 * one exception the P15.20 "no silently divergent copy" rule allows, made
 * explicit and checked rather than silent.
 */
export const SURFACE_ROLES: Record<'portal' | 'studio' | 'control', readonly Role[]> = {
  portal: ['portal_user', 'identity_owner'],
  studio: ['OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER', 'ADMIN', 'SUPER_ADMIN'],
  control: ['ADMIN', 'SUPER_ADMIN'],
};

function surfaceOf(pathname: string): 'portal' | 'studio' | 'control' | null {
  if (pathname === '/portal' || pathname.startsWith('/portal/')) return 'portal';
  if (pathname === '/studio' || pathname.startsWith('/studio/')) return 'studio';
  if (pathname === '/control' || pathname.startsWith('/control/')) return 'control';
  return null;
}

export async function middleware(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;

  if (PUBLIC_PATHS.has(pathname)) return NextResponse.next();

  const session = await resolveSession(request.headers.get('cookie'));

  if (!session) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('next', pathname);
    return NextResponse.redirect(loginUrl);
  }

  // SessionGuard's MFA gate is whole-session, every role (I-ID2) — not only
  // MFA_MANDATORY_ROLES, which governs mandatory *enrollment*, not the
  // per-request check. A session that exists but has not cleared MFA may
  // reach only the two MFA screens.
  if (!session.mfaVerified) {
    if (MFA_BOOTSTRAP_PATHS.has(pathname)) return NextResponse.next();
    return NextResponse.redirect(new URL('/mfa/challenge', request.url));
  }
  if (MFA_BOOTSTRAP_PATHS.has(pathname)) {
    return NextResponse.redirect(new URL(`/${surfaceForRole(session.role)}`, request.url));
  }

  if (pathname === '/') {
    return NextResponse.redirect(new URL(`/${surfaceForRole(session.role)}`, request.url));
  }

  const surface = surfaceOf(pathname);
  if (surface === null) return NextResponse.next();

  const allowed = SURFACE_ROLES[surface];
  if (!allowed.includes(session.role)) {
    // A role denied a whole surface is redirected to its own home surface,
    // not shown a bare 403 — the surface itself doesn't exist for this
    // session (api-contracts.md §2's "no existence disclosure" spirit
    // extended to navigation, not only to individual objects).
    return NextResponse.redirect(new URL(`/${surfaceForRole(session.role)}`, request.url));
  }

  return NextResponse.next();
}

export const config = {
  // Every navigable path except Next's own internals and static assets —
  // API route handlers under /api/* declare their own routeGuard and are
  // deliberately excluded (FF-17 AC-3 covers them separately).
  //
  // `vyra/` is the static asset directory under `public/`. It is excluded for
  // the same reason `favicon.ico` already is: a file in `public/` is served
  // from the site root, so without an exclusion it is matched here and a
  // logged-out visitor is redirected to `/login` instead of receiving it —
  // which breaks the decorative artwork on `/login` itself, the one screen a
  // logged-out visitor is *meant* to see. This grants no access to anything
  // protected: the directory holds only static images, and every guarded
  // route still resolves through the checks above.
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|vyra/).*)'],
};
