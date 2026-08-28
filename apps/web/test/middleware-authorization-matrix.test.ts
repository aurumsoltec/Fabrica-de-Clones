/**
 * P15.22 AC-3 — the generated authorization matrix covers rendered
 * `/control/*` and `/studio/*` surfaces with each role, matching the FF-17
 * mechanism.
 *
 * Unlike `apps/api`'s class 6 suite (which boots a real server against a
 * live database), this exercises `middleware.ts`'s exported `middleware`
 * function directly — `apps/web` holds no database connection, and the
 * actual authorization decision this file makes for every `/portal`,
 * `/studio` and `/control` request is entirely this function plus
 * `resolveSession` (mocked here to return each role's session deterministically,
 * the same role the real `apps/api` `GET /auth/session` would produce). This
 * proves the server-side decision, not what a hidden nav item implies
 * (C-14, EX-P15-01).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// `server-only` throws by design outside Next's own webpack resolution
// (its whole mechanism is a bundler-time alias, not a runtime check) — the
// documented vitest workaround is a no-op mock, same as Next's own bundler
// substitutes for a client bundle.
vi.mock('server-only', () => ({}));

vi.mock('../src/lib/session', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/session')>();
  return { ...actual, resolveSession: vi.fn() };
});

import { resolveSession, type Role } from '../src/lib/session';
import { middleware } from '../src/middleware';

const mockResolveSession = vi.mocked(resolveSession);

const ALL_ROLES = [
  'portal_user',
  'OPERATIONS_MANAGER',
  'CONTENT_STRATEGIST',
  'QA_REVIEWER',
  'PUBLISHER',
  'ADMIN',
  'SUPER_ADMIN',
] as const;

const SURFACE_PATH = {
  portal: '/portal/dashboard',
  studio: '/studio/overview',
  control: '/control/status',
} as const;

/** Mirrors `middleware.ts`'s own `SURFACE_ROLES` — the expected-allow table this test proves against. */
const ALLOWED: Record<keyof typeof SURFACE_PATH, ReadonlySet<string>> = {
  portal: new Set(['portal_user', 'identity_owner']),
  studio: new Set(['OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER', 'ADMIN', 'SUPER_ADMIN']),
  control: new Set(['ADMIN', 'SUPER_ADMIN']),
};

function sessionFor(role: Role) {
  return {
    userId: 'u1',
    tenantId: role === 'portal_user' || role === 'identity_owner' ? 't1' : null,
    email: 'actor@example.com',
    role,
    mfaVerified: true,
    issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  };
}

async function runMiddleware(path: string) {
  const request = new NextRequest(new URL(path, 'http://localhost:3001'));
  return middleware(request);
}

function isAllowed(response: Awaited<ReturnType<typeof middleware>>): boolean {
  return response.headers.get('location') === null;
}

beforeEach(() => {
  mockResolveSession.mockReset();
});

describe('P15.22 AC-3 — class 6-equivalent authorization matrix for rendered /control and /studio routes', () => {
  for (const surface of ['portal', 'studio', 'control'] as const) {
    for (const role of ALL_ROLES) {
      const expected = ALLOWED[surface].has(role);
      it(`${role} × ${surface} → ${expected ? 'ALLOW' : 'DENY'}`, async () => {
        mockResolveSession.mockResolvedValue(sessionFor(role));
        const response = await runMiddleware(SURFACE_PATH[surface]);
        expect(isAllowed(response)).toBe(expected);
      });
    }
  }

  it('EX-P15-01 — a QA_REVIEWER session requesting a Control screen route is denied server-side, not rendered filtered', async () => {
    mockResolveSession.mockResolvedValue(sessionFor('QA_REVIEWER'));
    const response = await runMiddleware(SURFACE_PATH.control);
    expect(isAllowed(response)).toBe(false);
    expect(response.headers.get('location')).toContain('/studio');
  });

  it('an unauthenticated request to any surface is redirected to /login, not rendered', async () => {
    mockResolveSession.mockResolvedValue(null);
    for (const path of Object.values(SURFACE_PATH)) {
      const response = await runMiddleware(path);
      expect(response.headers.get('location')).toContain('/login');
    }
  });

  it('a session pending MFA verification reaches only the MFA screens, never a surface', async () => {
    mockResolveSession.mockResolvedValue({ ...sessionFor('portal_user'), mfaVerified: false });
    const response = await runMiddleware(SURFACE_PATH.portal);
    expect(response.headers.get('location')).toContain('/mfa/challenge');
  });
});
