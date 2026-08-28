import { NextResponse } from 'next/server';

/**
 * Liveness for the web process (cicd.md §3): reports the running commit SHA so
 * a deployed artifact is traceable to a commit.
 *
 * This is process infrastructure, not a VYRA product route: it performs no
 * database, queue or provider call and exposes no product data.
 *
 * `routeGuard` (P3.07 AC-3): FF-17 covers `apps/web` server-side routes as
 * well as `apps/api`, since P15 renders authorized screens through this same
 * App Router. A plain object literal, not `@vyra/security`'s helpers —
 * `apps/web` does not depend on that package, and this route needs no more
 * than the shape FF-17's manifest reads.
 */
export const routeGuard = { access: 'public' };

export const dynamic = 'force-dynamic';

export function GET() {
  return NextResponse.json({
    status: 'ok',
    process: 'web',
    commitSha: process.env.COMMIT_SHA ?? 'unknown',
  });
}
