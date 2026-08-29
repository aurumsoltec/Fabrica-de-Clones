import type { SeededInternalUser, SeededTenant } from './seed';

/**
 * Class 14 scenario definitions (P16.09 AC-2) — every scenario is tagged
 * `routeClass` matching NFR-01 (read) / NFR-02 (write) exactly, and a
 * `screen` tag for the subset that composes the NFR-03 "critical screen"
 * measurement (the Portal dashboard round-trip: calendar + usage + content
 * items, the three reads a first-paint dashboard actually issues).
 */

export interface Session {
  kind: 'portal' | 'internal';
  cookieHeader: string;
  csrfToken: string;
  tenantId?: string;
}

export interface ScenarioResult {
  scenarioName: string;
  routeClass: 'read' | 'write';
  screen: boolean;
  status: number;
  durationMs: number;
  ok: boolean;
}

export interface Scenario {
  name: string;
  routeClass: 'read' | 'write';
  /** Counted toward the NFR-03 critical-screen composite when true. */
  screen: boolean;
  sessionKind: 'portal' | 'internal';
  weight: number;
  run: (baseUrl: string, session: Session) => Promise<{ status: number }>;
}

async function timed<T>(fn: () => Promise<T>): Promise<{ result: T; durationMs: number }> {
  const startedAt = performance.now();
  const result = await fn();
  return { result, durationMs: performance.now() - startedAt };
}

function authHeaders(session: Session, withCsrf = false): Record<string, string> {
  const headers: Record<string, string> = { Cookie: session.cookieHeader };
  if (withCsrf) headers['X-CSRF-Token'] = session.csrfToken;
  return headers;
}

export const SCENARIOS: Scenario[] = [
  // ── Portal dashboard/read path (NFR-01, NFR-03 critical screen) ────────
  {
    name: 'portal.dashboard.calendar',
    routeClass: 'read',
    screen: true,
    sessionKind: 'portal',
    weight: 3,
    run: async (baseUrl, session) => {
      const from = new Date().toISOString();
      const to = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const res = await fetch(`${baseUrl}/api/v1/calendar?from=${from}&to=${to}`, { headers: authHeaders(session) });
      return { status: res.status };
    },
  },
  {
    name: 'portal.dashboard.usage',
    routeClass: 'read',
    screen: true,
    sessionKind: 'portal',
    weight: 3,
    run: async (baseUrl, session) => {
      const res = await fetch(`${baseUrl}/api/v1/usage/current-cycle`, { headers: authHeaders(session) });
      return { status: res.status };
    },
  },
  {
    name: 'portal.dashboard.contentItems',
    routeClass: 'read',
    screen: true,
    sessionKind: 'portal',
    weight: 4,
    run: async (baseUrl, session) => {
      const res = await fetch(`${baseUrl}/api/v1/content-items?limit=25`, { headers: authHeaders(session) });
      return { status: res.status };
    },
  },
  {
    name: 'portal.subscription',
    routeClass: 'read',
    screen: false,
    sessionKind: 'portal',
    weight: 2,
    run: async (baseUrl, session) => {
      const res = await fetch(`${baseUrl}/api/v1/subscription`, { headers: authHeaders(session) });
      return { status: res.status };
    },
  },
  // ── Content request/write path (NFR-02) ─────────────────────────────────
  {
    name: 'portal.contentRequest.create',
    routeClass: 'write',
    screen: false,
    sessionKind: 'portal',
    weight: 3,
    run: async (baseUrl, session) => {
      const res = await fetch(`${baseUrl}/api/v1/content-requests`, {
        method: 'POST',
        headers: { ...authHeaders(session, true), 'Content-Type': 'application/json' },
        body: JSON.stringify({ objective: 'load-profile request', channel: 'instagram' }),
      });
      return { status: res.status };
    },
  },
  // ── Studio operational read (NFR-01) ────────────────────────────────────
  {
    name: 'studio.queues',
    routeClass: 'read',
    screen: false,
    sessionKind: 'internal',
    weight: 2,
    run: async (baseUrl, session) => {
      const res = await fetch(`${baseUrl}/api/v1/studio/queues`, { headers: authHeaders(session) });
      return { status: res.status };
    },
  },
  {
    name: 'studio.qaQueue',
    routeClass: 'read',
    screen: false,
    sessionKind: 'internal',
    weight: 2,
    run: async (baseUrl, session) => {
      const res = await fetch(`${baseUrl}/api/v1/studio/qa-queue`, { headers: authHeaders(session) });
      return { status: res.status };
    },
  },
  // ── Control operational read (NFR-01) ───────────────────────────────────
  {
    name: 'control.providerHealth',
    routeClass: 'read',
    screen: false,
    sessionKind: 'internal',
    weight: 1,
    run: async (baseUrl, session) => {
      const res = await fetch(`${baseUrl}/api/v1/control/provider-health`, { headers: authHeaders(session) });
      return { status: res.status };
    },
  },
];

/** `login` — real session establishment, the same cookie/CSRF shape every integration test's `cookiesFrom` parses. */
export async function login(baseUrl: string, email: string, password: string): Promise<{ cookieHeader: string; csrfToken: string }> {
  const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (res.status !== 200) {
    throw new Error(`login failed for ${email}: HTTP ${res.status} — ${await res.text()}`);
  }
  const rawCookies = res.headers.getSetCookie?.() ?? [];
  const cookieHeader = rawCookies.map((c) => c.split(';')[0]).join('; ');
  const csrfCookie = rawCookies.find((c) => c.startsWith('vyra_csrf='));
  const csrfToken = csrfCookie ? decodeURIComponent(csrfCookie.split(';')[0]!.split('=')[1]!) : '';
  if (!csrfToken) throw new Error(`login for ${email} produced no vyra_csrf cookie`);
  return { cookieHeader, csrfToken };
}

export async function buildSessions(
  baseUrl: string,
  tenants: SeededTenant[],
  internalUsers: SeededInternalUser[],
  password: string,
): Promise<Session[]> {
  const portalSessions = await Promise.all(
    tenants.map(async (t): Promise<Session> => {
      const { cookieHeader, csrfToken } = await login(baseUrl, t.portalEmail, password);
      return { kind: 'portal', cookieHeader, csrfToken, tenantId: t.tenantId };
    }),
  );
  const internalSessions = await Promise.all(
    internalUsers.map(async (u): Promise<Session> => {
      const { cookieHeader, csrfToken } = await login(baseUrl, u.email, password);
      return { kind: 'internal', cookieHeader, csrfToken };
    }),
  );
  return [...portalSessions, ...internalSessions];
}

/** Weighted-random pick among scenarios matching the session's kind. */
export function pickScenario(session: Session): Scenario {
  const pool = SCENARIOS.filter((s) => s.sessionKind === session.kind);
  const totalWeight = pool.reduce((sum, s) => sum + s.weight, 0);
  let roll = Math.random() * totalWeight;
  for (const scenario of pool) {
    roll -= scenario.weight;
    if (roll <= 0) return scenario;
  }
  return pool[pool.length - 1]!;
}

export { timed };
