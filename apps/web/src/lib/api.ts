import 'server-only';

/**
 * Thin `apps/api` HTTP client for Server Actions/Route Handlers (P15.03+).
 *
 * apps/web holds no database connection and no `@vyra/contracts`/
 * `@vyra/security` import (ADR-0003) — every mutation is a real HTTP call to
 * the real API, and every error the UI renders is the API's own RFC 9457
 * `code`, never a re-derived or guessed one (api-contracts.md §2).
 */

export interface ProblemDetails {
  readonly status: number;
  readonly code: string;
  readonly title: string;
  readonly detail?: string;
}

export class ApiError extends Error {
  readonly problem: ProblemDetails;
  constructor(problem: ProblemDetails) {
    super(problem.detail ?? problem.title);
    this.problem = problem;
  }
}

function apiBaseUrl(): string {
  return process.env.API_INTERNAL_URL ?? 'http://localhost:3000';
}

async function toProblem(response: Response): Promise<ProblemDetails> {
  try {
    const body: unknown = await response.json();
    if (typeof body === 'object' && body !== null) {
      const b = body as Record<string, unknown>;
      return {
        status: response.status,
        code: typeof b.code === 'string' ? b.code : 'internal_error',
        title: typeof b.title === 'string' ? b.title : response.statusText,
        detail: typeof b.detail === 'string' ? b.detail : undefined,
      };
    }
  } catch {
    // Body was not JSON (or empty) — fall through to the generic problem.
  }
  return { status: response.status, code: 'internal_error', title: response.statusText };
}

/**
 * A cookie as parsed out of one `Set-Cookie` response header, ready to be
 * replayed onto the browser via `next/headers`' `cookies().set(...)`. Only
 * the attributes `apps/api` actually sets are parsed (`Max-Age`, `Path`,
 * `HttpOnly`, `Secure`, `SameSite`) — this is a relay, not a general-purpose
 * cookie parser.
 */
export interface RelayCookie {
  name: string;
  value: string;
  maxAge?: number;
  path: string;
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'lax' | 'strict' | 'none';
}

export function parseSetCookie(header: string): RelayCookie | null {
  const parts = header.split(';').map((p) => p.trim());
  const first = parts[0];
  if (!first) return null;
  const eq = first.indexOf('=');
  if (eq === -1) return null;
  const name = first.slice(0, eq);
  const value = first.slice(eq + 1);
  const cookie: RelayCookie = { name, value, path: '/', httpOnly: false, secure: false, sameSite: 'lax' };
  for (const attr of parts.slice(1)) {
    const [rawKey, rawVal] = attr.split('=');
    const key = rawKey?.toLowerCase();
    if (key === 'max-age') cookie.maxAge = Number(rawVal);
    else if (key === 'path') cookie.path = rawVal ?? '/';
    else if (key === 'httponly') cookie.httpOnly = true;
    else if (key === 'secure') cookie.secure = true;
    else if (key === 'samesite') cookie.sameSite = (rawVal?.toLowerCase() as RelayCookie['sameSite']) ?? 'lax';
  }
  return cookie;
}

export interface ApiCallResult<T> {
  body: T;
  setCookies: RelayCookie[];
}

/**
 * POST/DELETE with a JSON body, forwarding the caller's `Cookie` header and
 * (when the route needs one) the CSRF header, and surfacing every
 * `Set-Cookie` the API sent back for the caller to replay onto the browser.
 */
export async function apiCall<T = unknown>(
  method: 'POST' | 'DELETE' | 'GET' | 'PATCH',
  path: string,
  opts: {
    body?: unknown;
    cookieHeader: string | null;
    csrfToken?: string | null;
    /**
     * Sent as `x-correlation-id` (`packages/contracts/src/http/headers.ts`) —
     * `apps/api`'s creating routes fold this into the transition's own
     * idempotency key (`workflow.controller.ts`'s `createRequest`), so a
     * double-submitted form only has one effect when the same value is
     * reused across both attempts (api-contracts.md §1's Idempotency-Key
     * requirement). Generate once per logical submission attempt, not once
     * per `apiCall` invocation.
     */
    idempotencyKey?: string;
  } = { cookieHeader: null },
): Promise<ApiCallResult<T>> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (opts.cookieHeader) headers.cookie = opts.cookieHeader;
  if (opts.csrfToken) headers['x-csrf-token'] = opts.csrfToken;
  if (opts.idempotencyKey) headers['x-correlation-id'] = opts.idempotencyKey;

  const response = await fetch(`${apiBaseUrl()}/api/v1${path}`, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    cache: 'no-store',
  });

  if (!response.ok) throw new ApiError(await toProblem(response));

  const setCookies = (response.headers.getSetCookie?.() ?? [])
    .map(parseSetCookie)
    .filter((c): c is RelayCookie => c !== null);

  const body = response.status === 204 ? (undefined as T) : ((await response.json()) as T);
  return { body, setCookies };
}
