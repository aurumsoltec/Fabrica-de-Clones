/**
 * FF-23 — "Authentication hardening is present" (P3.10).
 * fitness-functions.md FF-23: "tests asserting Argon2id parameters meet the
 * configured minimum, cookies carry HttpOnly+Secure+SameSite, lockout
 * triggers after the configured failures, MFA is required for
 * ADMIN/SUPER_ADMIN, and a revoked session is rejected on the next request."
 *
 * Pure analysis library, same shape as `lib/graph.mjs` and
 * `lib/route-manifest.mjs`: takes a root, returns violations, never exits or
 * prints. Each check reads the real implementation file that carries the
 * control — not documentation — so removing the control from that file is
 * exactly what turns the corresponding check red (AC-2).
 *
 * "Revoked session rejected on the next request" is proven for real against
 * PostgreSQL by `apps/api/test/identity/session-revocation.integration.test.ts`
 * (EX-P3-01); the check here verifies the *wiring* that makes that possible
 * — `assertSessionUsable` actually consults `revokedAt` — a static
 * precondition, not a substitute for the integration proof.
 */

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const PATHS = {
  passwordHash: join('packages', 'security', 'src', 'password-hash.ts'),
  roles: join('packages', 'security', 'src', 'roles.ts'),
  cookies: join('apps', 'api', 'src', 'modules', 'identity', 'infrastructure', 'cookies.ts'),
  loginService: join('apps', 'api', 'src', 'modules', 'identity', 'application', 'login.service.ts'),
  identityModule: join('apps', 'api', 'src', 'modules', 'identity', 'identity.module.ts'),
  sessionGuard: join('apps', 'api', 'src', 'modules', 'identity', 'infrastructure', 'session.guard.ts'),
  sessionPolicy: join('apps', 'api', 'src', 'modules', 'identity', 'domain', 'session-policy.ts'),
};

function readIfExists(root, relative) {
  const full = join(root, relative);
  if (!existsSync(full)) return null;
  return readFileSync(full, 'utf8');
}

function check(id, message, condition, violations) {
  if (!condition) violations.push({ rule: id, message });
}

/** AC-1: "Argon2id parameters meet the configured minimum." */
function checkArgon2(root, violations) {
  const text = readIfExists(root, PATHS.passwordHash);
  if (text === null) {
    violations.push({ rule: 'argon2-source-missing', message: `${PATHS.passwordHash} does not exist` });
    return;
  }
  check(
    'argon2-algorithm-fixed',
    `${PATHS.passwordHash}: the algorithm must be fixed to Argon2id (ADR-0005) — no literal '2' assigned to algorithm found`,
    /const ARGON2ID = 2/.test(text) && /algorithm:\s*ARGON2ID/.test(text),
    violations,
  );
  check(
    'argon2-params-from-caller',
    `${PATHS.passwordHash}: hashPassword must take its parameters from the caller (packages/config), not a literal — the (params: Argon2Params) signature is missing`,
    /function hashPassword\([^)]*params:\s*Argon2Params/.test(text),
    violations,
  );
  // Scoped to the function that actually feeds the native hasher
  // (`toNativeOptions`) — not the whole file, which legitimately also
  // declares OWASP_MINIMUM_ARGON2_PARAMS as a named reference constant
  // (never itself passed straight to the hasher; see AC-1's "from the
  // caller" check above, which is what enforces that constants alone cannot
  // reach the hasher without going through a caller-supplied params object).
  const nativeOptionsFn = /function toNativeOptions\([^)]*\)\s*\{([\s\S]*?)\n\}/.exec(text);
  check(
    'argon2-no-hardcoded-cost',
    `${PATHS.passwordHash}: toNativeOptions must read memoryCost/timeCost/parallelism from the params argument, not a literal`,
    nativeOptionsFn !== null &&
      !/memoryCost:\s*\d/.test(nativeOptionsFn[1]) &&
      !/timeCost:\s*\d/.test(nativeOptionsFn[1]) &&
      /memoryCost:\s*params\./.test(nativeOptionsFn[1]) &&
      /timeCost:\s*params\./.test(nativeOptionsFn[1]),
    violations,
  );
}

/** "Cookies carry HttpOnly+Secure+SameSite." */
function checkCookies(root, violations) {
  const text = readIfExists(root, PATHS.cookies);
  if (text === null) {
    violations.push({ rule: 'cookies-source-missing', message: `${PATHS.cookies} does not exist` });
    return;
  }
  // Only the session cookie's own flags matter here — isolate the
  // SESSION_COOKIE_NAME assignment block from the CSRF cookie block below it.
  const sessionBlock = text.slice(0, text.indexOf('CSRF_COOKIE_NAME,'));
  check(
    'cookie-httponly',
    `${PATHS.cookies}: the session cookie must set httpOnly: true (security-architecture.md §1)`,
    /httpOnly:\s*true/.test(sessionBlock),
    violations,
  );
  check(
    'cookie-secure',
    `${PATHS.cookies}: the session cookie must set secure: true`,
    /secure:\s*true/.test(sessionBlock),
    violations,
  );
  check(
    'cookie-samesite',
    `${PATHS.cookies}: the session cookie must set sameSite: 'lax'`,
    /sameSite:\s*['"]lax['"]/i.test(sessionBlock),
    violations,
  );
}

/** "Lockout triggers after the configured failures." */
function checkLockout(root, violations) {
  const loginText = readIfExists(root, PATHS.loginService);
  const moduleText = readIfExists(root, PATHS.identityModule);
  if (loginText === null) {
    violations.push({ rule: 'lockout-source-missing', message: `${PATHS.loginService} does not exist` });
    return;
  }
  check(
    'lockout-enforced-on-failure',
    `${PATHS.loginService}: a failed login must call recordFailedAttempt / isLocked (P3.04)`,
    /recordFailedAttempt\(/.test(loginText) && /isLocked\(/.test(loginText),
    violations,
  );
  if (moduleText !== null) {
    check(
      'lockout-threshold-configurable',
      `${PATHS.identityModule}: lockout.maxAttempts must come from configuration (AUTH_LOCKOUT_MAX_ATTEMPTS), not a literal`,
      /maxAttempts:\s*config\.AUTH_LOCKOUT_MAX_ATTEMPTS/.test(moduleText),
      violations,
    );
  }
}

/** "MFA is required for ADMIN/SUPER_ADMIN." */
function checkMfaMandatory(root, violations) {
  const rolesText = readIfExists(root, PATHS.roles);
  const guardText = readIfExists(root, PATHS.sessionGuard);
  if (rolesText === null) {
    violations.push({ rule: 'mfa-roles-source-missing', message: `${PATHS.roles} does not exist` });
    return;
  }
  // `[^=]*=` skips past the type annotation (`readonly InternalRole[]`, which
  // itself contains a `[]` before the `=`) to the actual array literal.
  const mfaBlockMatch = /MFA_MANDATORY_ROLES[^=]*=\s*\[([^\]]*)\]/.exec(rolesText);
  const mandatory = mfaBlockMatch ? [...mfaBlockMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1]) : [];
  check(
    'mfa-mandatory-super-admin',
    `${PATHS.roles}: MFA_MANDATORY_ROLES must include 'SUPER_ADMIN' (security-architecture.md §1.1, I-ID2)`,
    mandatory.includes('SUPER_ADMIN'),
    violations,
  );
  check(
    'mfa-mandatory-admin',
    `${PATHS.roles}: MFA_MANDATORY_ROLES must include 'ADMIN' (security-architecture.md §1.1, I-ID2)`,
    mandatory.includes('ADMIN'),
    violations,
  );
  if (guardText !== null) {
    check(
      'mfa-gate-enforced-at-guard',
      `${PATHS.sessionGuard}: the guard must deny an unverified (mfaVerified === false) session outside the MFA bootstrap routes`,
      /mfaVerified/.test(guardText) && /MFA_BOOTSTRAP_ACTIONS/.test(guardText),
      violations,
    );
  }
}

/** "A revoked session is rejected on the next request" — the static wiring precondition. */
function checkRevocationWiring(root, violations) {
  const text = readIfExists(root, PATHS.sessionPolicy);
  if (text === null) {
    violations.push({ rule: 'session-policy-source-missing', message: `${PATHS.sessionPolicy} does not exist` });
    return;
  }
  check(
    'revocation-checked',
    `${PATHS.sessionPolicy}: assertSessionUsable must reject a session whose revokedAt is set (P3.02 AC-2/AC-3)`,
    /revokedAt\s*!==\s*null/.test(text) && /SessionInvalidError\('revoked'\)/.test(text),
    violations,
  );
  check(
    'expiry-checked',
    `${PATHS.sessionPolicy}: assertSessionUsable must reject an expired session`,
    /expiresAt\.getTime\(\)\s*<=\s*now\.getTime\(\)/.test(text),
    violations,
  );
}

/** Run every FF-23 check against a repository root. Never throws; returns violations. */
export function analyzeAuthHardening(root) {
  const violations = [];
  checkArgon2(root, violations);
  checkCookies(root, violations);
  checkLockout(root, violations);
  checkMfaMandatory(root, violations);
  checkRevocationWiring(root, violations);
  return violations;
}
