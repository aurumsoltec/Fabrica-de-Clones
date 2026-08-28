/**
 * FF-12 — "No mechanism bypasses provider voice verification" (P5.08).
 *
 * fitness-functions.md FF-12: two independent checks.
 *  (a) a banned-phrase scan for bypass/skip/fake-captcha language outside
 *      test scope;
 *  (b) a structural check that `voice_clone.verification_state` is written
 *      only from the provider adapter's state mapper — never a hardcoded
 *      literal from a use case.
 *
 * Pure analysis library: takes file lists/contents, returns violations,
 * never exits or prints. Mirrors `lib/route-manifest.mjs` and `lib/
 * generation-entry-point.mjs`'s shape.
 */

/** fitness-functions.md FF-12's own pattern, verbatim. */
export const BANNED_PHRASE_PATTERN = /skip.?verif|bypass.?verif|fake.?captcha|mock.?owner/i;

const TEST_PATH_SEGMENT = /(^|\/)(test|tests)(\/|$)/;
const TEST_FILE_SUFFIX = /\.(test|spec)\.(ts|tsx|mts|cts|js|mjs)$/;

export const isTestPath = (relPath) => TEST_PATH_SEGMENT.test(relPath) || TEST_FILE_SUFFIX.test(relPath);

/**
 * (a) — `grep -rEni "skip.?verif|bypass.?verif|fake.?captcha|mock.?owner"
 * apps packages --include=*.ts` outside `tests/`.
 */
export function scanForBypassPhrases(files) {
  const violations = [];
  for (const { path, content } of files) {
    if (isTestPath(path)) continue;
    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      if (BANNED_PHRASE_PATTERN.test(lines[i])) {
        violations.push({
          rule: 'bypass-phrase',
          file: path,
          line: i + 1,
          message: `${path}:${i + 1}: bypass/skip-verification language found outside test scope (FF-12)`,
        });
      }
    }
  }
  return violations;
}

/**
 * (b) — `voice_clone.verification_state` is only written from the provider
 * adapter's state mapper, never from a use case. Detected as a hardcoded
 * string-literal assignment to `verificationState`/`verification_state`
 * outside the allowlisted mapper/repository files — a type declaration
 * (`verificationState: VoiceVerificationState`) uses a type identifier, not
 * a quoted literal, so it never matches.
 */
const WRITE_PATTERN = /\bverification_?[Ss]tate\s*[:=]\s*['"]/;

/** The only files permitted to construct a `verification_state` value. */
export const VERIFICATION_STATE_WRITE_ALLOWLIST = [
  'apps/api/src/modules/voice-identity/domain/clone-state-mapper.ts',
  'apps/api/src/modules/voice-identity/infrastructure/voice-clone-repositories.ts',
];

export function scanForVerificationStateBypass(files, allowlist = VERIFICATION_STATE_WRITE_ALLOWLIST) {
  const violations = [];
  for (const { path, content } of files) {
    if (isTestPath(path)) continue;
    if (allowlist.some((allowed) => path === allowed || path.endsWith(`/${allowed}`))) continue;

    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      if (WRITE_PATTERN.test(lines[i])) {
        violations.push({
          rule: 'unauthorized-verification-state-write',
          file: path,
          line: i + 1,
          message: `${path}:${i + 1}: a hardcoded verification_state literal outside the provider adapter's state mapper is a verification bypass (FF-12, I-VC1)`,
        });
      }
    }
  }
  return violations;
}

export function analyzeVoiceVerification(files) {
  return {
    violations: [...scanForBypassPhrases(files), ...scanForVerificationStateBypass(files)],
  };
}
