import type { Request, Response } from 'express';
import { csrfTokenFor } from '@vyra/security';

/**
 * Session and CSRF cookie flags — `security-architecture.md` §1: "Cookie
 * flags: `HttpOnly`, `Secure`, `SameSite=Lax`, host-only, `Path=/`."
 *
 * The CSRF cookie is deliberately **not** `HttpOnly` (P3.05): same-origin
 * JavaScript must be able to read it to echo it back in the `X-CSRF-Token`
 * header, which is the whole mechanism.
 */
export const SESSION_COOKIE_NAME = 'vyra_session';
export const CSRF_COOKIE_NAME = 'vyra_csrf';

export function setSessionCookies(
  res: Response,
  sessionRawToken: string,
  sessionHash: string,
  csrfSecret: Buffer,
  maxAgeMs: number,
): void {
  res.cookie(SESSION_COOKIE_NAME, sessionRawToken, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeMs,
  });
  res.cookie(CSRF_COOKIE_NAME, csrfTokenFor(sessionHash, csrfSecret), {
    httpOnly: false,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeMs,
  });
}

export function clearSessionCookies(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
  res.clearCookie(CSRF_COOKIE_NAME, { path: '/' });
}

/** The single cookie-header parser used by every request path (guard, controller). */
export function readSessionCookie(req: Request): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === SESSION_COOKIE_NAME) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return null;
}
