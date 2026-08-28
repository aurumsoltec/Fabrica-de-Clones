/**
 * P3.10 verification gate — "FF-23 green on the clean tree and red on each
 * seeded removal."
 *
 * Every case copies the real implementation file into a throwaway tree,
 * removes exactly one control, and asserts FF-23 turns red for that specific
 * reason — AC-2: "Removing any one control turns the check red." A check
 * that has never been observed failing is not a check.
 */
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';
import { analyzeAuthHardening } from '../../scripts/fitness/lib/auth-hardening.mjs';

const REPO_ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

const SOURCE_FILES = {
  passwordHash: join('packages', 'security', 'src', 'password-hash.ts'),
  roles: join('packages', 'security', 'src', 'roles.ts'),
  cookies: join('apps', 'api', 'src', 'modules', 'identity', 'infrastructure', 'cookies.ts'),
  loginService: join('apps', 'api', 'src', 'modules', 'identity', 'application', 'login.service.ts'),
  identityModule: join('apps', 'api', 'src', 'modules', 'identity', 'identity.module.ts'),
  sessionGuard: join('apps', 'api', 'src', 'modules', 'identity', 'infrastructure', 'session.guard.ts'),
  sessionPolicy: join('apps', 'api', 'src', 'modules', 'identity', 'domain', 'session-policy.ts'),
};

/** Build a throwaway tree from the REAL repo's files, so a seed only mutates one. */
function seedFromReal(overrides) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff23-'));
  temporary.push(root);
  for (const [key, relative] of Object.entries(SOURCE_FILES)) {
    const contents = key in overrides ? overrides[key] : readFileSync(join(REPO_ROOT, relative), 'utf8');
    const path = join(root, relative);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, contents);
  }
  return root;
}

describe('FF-23 — the real repository (clean tree)', () => {
  it('passes: every hardening control is present', () => {
    const violations = analyzeAuthHardening(REPO_ROOT);
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  });
});

describe('FF-23 AC-2 — seeded removal of each control turns it red', () => {
  it('the algorithm no longer fixed to Argon2id', () => {
    const real = readFileSync(join(REPO_ROOT, SOURCE_FILES.passwordHash), 'utf8');
    const mutated = real.replace('algorithm: ARGON2ID,', "algorithm: 0, // argon2d, not id");
    const root = seedFromReal({ passwordHash: mutated });
    const violations = analyzeAuthHardening(root);
    expect(violations.map((v) => v.rule)).toContain('argon2-algorithm-fixed');
  });

  it('Argon2id parameters hardcoded instead of taken from the caller', () => {
    const real = readFileSync(join(REPO_ROOT, SOURCE_FILES.passwordHash), 'utf8');
    const mutated = real.replace('memoryCost: params.memoryCostKib,', 'memoryCost: 19456,');
    const root = seedFromReal({ passwordHash: mutated });
    const violations = analyzeAuthHardening(root);
    expect(violations.map((v) => v.rule)).toContain('argon2-no-hardcoded-cost');
  });

  it('the session cookie loses HttpOnly', () => {
    const real = readFileSync(join(REPO_ROOT, SOURCE_FILES.cookies), 'utf8');
    // Only the first occurrence (the session cookie's own httpOnly flag).
    const mutated = real.replace('httpOnly: true,', 'httpOnly: false,');
    const root = seedFromReal({ cookies: mutated });
    const violations = analyzeAuthHardening(root);
    expect(violations.map((v) => v.rule)).toContain('cookie-httponly');
  });

  it('the session cookie loses Secure', () => {
    const real = readFileSync(join(REPO_ROOT, SOURCE_FILES.cookies), 'utf8');
    const mutated = real.replace(
      /res\.cookie\(SESSION_COOKIE_NAME, sessionRawToken, \{[\s\S]*?secure: true,/,
      (m) => m.replace('secure: true,', 'secure: false,'),
    );
    expect(mutated).not.toBe(real); // the replace actually matched something
    const root = seedFromReal({ cookies: mutated });
    const violations = analyzeAuthHardening(root);
    expect(violations.map((v) => v.rule)).toContain('cookie-secure');
  });

  it('the session cookie loses SameSite=Lax', () => {
    const real = readFileSync(join(REPO_ROOT, SOURCE_FILES.cookies), 'utf8');
    const mutated = real.replace(
      /res\.cookie\(SESSION_COOKIE_NAME, sessionRawToken, \{[\s\S]*?sameSite: 'lax',/,
      (m) => m.replace("sameSite: 'lax',", "sameSite: 'none',"),
    );
    expect(mutated).not.toBe(real);
    const root = seedFromReal({ cookies: mutated });
    const violations = analyzeAuthHardening(root);
    expect(violations.map((v) => v.rule)).toContain('cookie-samesite');
  });

  it('EX-P3-10a — CSRF enforcement removed is out of this check\'s scope by design (belongs to P3.05\'s own suite), but lockout removal is caught here', () => {
    const real = readFileSync(join(REPO_ROOT, SOURCE_FILES.loginService), 'utf8');
    const mutated = real
      .replace(/const decision = recordFailedAttempt\([^)]*\);\n/, '')
      .replace(/if \(isLocked\(lockState, now\)\) \{[\s\S]*?\n {6}\}\n\n/, '');
    const root = seedFromReal({ loginService: mutated });
    const violations = analyzeAuthHardening(root);
    expect(violations.map((v) => v.rule)).toContain('lockout-enforced-on-failure');
  });

  it('the lockout threshold becomes a hardcoded literal instead of configuration', () => {
    const real = readFileSync(join(REPO_ROOT, SOURCE_FILES.identityModule), 'utf8');
    const mutated = real.replace('maxAttempts: config.AUTH_LOCKOUT_MAX_ATTEMPTS,', 'maxAttempts: 5,');
    expect(mutated).not.toBe(real);
    const root = seedFromReal({ identityModule: mutated });
    const violations = analyzeAuthHardening(root);
    expect(violations.map((v) => v.rule)).toContain('lockout-threshold-configurable');
  });

  it('SUPER_ADMIN removed from the MFA-mandatory role list', () => {
    const real = readFileSync(join(REPO_ROOT, SOURCE_FILES.roles), 'utf8');
    const mutated = real.replace("['SUPER_ADMIN', 'ADMIN']", "['ADMIN']");
    expect(mutated).not.toBe(real);
    const root = seedFromReal({ roles: mutated });
    const violations = analyzeAuthHardening(root);
    expect(violations.map((v) => v.rule)).toContain('mfa-mandatory-super-admin');
  });

  it('ADMIN removed from the MFA-mandatory role list', () => {
    const real = readFileSync(join(REPO_ROOT, SOURCE_FILES.roles), 'utf8');
    const mutated = real.replace("['SUPER_ADMIN', 'ADMIN']", "['SUPER_ADMIN']");
    expect(mutated).not.toBe(real);
    const root = seedFromReal({ roles: mutated });
    const violations = analyzeAuthHardening(root);
    expect(violations.map((v) => v.rule)).toContain('mfa-mandatory-admin');
  });

  it('the MFA gate stops being enforced at the guard', () => {
    const real = readFileSync(join(REPO_ROOT, SOURCE_FILES.sessionGuard), 'utf8');
    // Remove every mention of the bootstrap allowlist and the mfaVerified
    // check itself — whatever the exact surrounding block looks like, the
    // gate is gone once neither symbol appears.
    const mutated = real
      .split('\n')
      .filter((line) => !line.includes('mfaVerified') && !line.includes('MFA_BOOTSTRAP_ACTIONS'))
      .join('\n');
    expect(mutated).not.toBe(real);
    const root = seedFromReal({ sessionGuard: mutated });
    const violations = analyzeAuthHardening(root);
    expect(violations.map((v) => v.rule)).toContain('mfa-gate-enforced-at-guard');
  });

  it('P3.02 AC-2/AC-3 — revocation stops being checked before trusting a session', () => {
    const real = readFileSync(join(REPO_ROOT, SOURCE_FILES.sessionPolicy), 'utf8');
    const mutated = real.replace(
      "if (session.revokedAt !== null) throw new SessionInvalidError('revoked');\n",
      '',
    );
    expect(mutated).not.toBe(real);
    const root = seedFromReal({ sessionPolicy: mutated });
    const violations = analyzeAuthHardening(root);
    expect(violations.map((v) => v.rule)).toContain('revocation-checked');
  });

  it('expiry stops being checked', () => {
    const real = readFileSync(join(REPO_ROOT, SOURCE_FILES.sessionPolicy), 'utf8');
    const mutated = real
      .split('\n')
      .filter((line) => !line.includes('session.expiresAt.getTime()'))
      .join('\n');
    expect(mutated).not.toBe(real);
    const root = seedFromReal({ sessionPolicy: mutated });
    const violations = analyzeAuthHardening(root);
    expect(violations.map((v) => v.rule)).toContain('expiry-checked');
  });
});
