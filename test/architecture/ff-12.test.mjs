/**
 * P5.08 verification gate — "FF-12 green on the clean tree and red on a
 * seeded bypass."
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import {
  analyzeVoiceVerification,
  scanForBypassPhrases,
  scanForVerificationStateBypass,
  VERIFICATION_STATE_WRITE_ALLOWLIST,
} from '../../scripts/fitness/lib/voice-verification.mjs';

const ROOT = process.cwd();

function realTrackedFiles() {
  const git = (args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const tracked = (git(['ls-files']).stdout ?? '').split('\n').filter(Boolean);
  return tracked
    .filter((f) => (f.startsWith('apps/') || f.startsWith('packages/')) && /\.(ts|tsx)$/.test(f))
    .map((path) => ({ path, content: readFileSync(join(path), 'utf8') }));
  function join(p) {
    return `${ROOT}/${p}`;
  }
}

describe('FF-12 — the real repository (clean tree)', () => {
  it('passes: no bypass phrase and no unauthorized verification_state write', () => {
    const { violations } = analyzeVoiceVerification(realTrackedFiles());
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  });

  it('the allowlist names the real state-mapper and repository files', () => {
    for (const rel of VERIFICATION_STATE_WRITE_ALLOWLIST) {
      expect(() => readFileSync(`${ROOT}/${rel}`, 'utf8')).not.toThrow();
    }
  });
});

describe('EX-P5-03 / seeded bypass — a hardcoded verification_state literal outside the mapper turns FF-12 red', () => {
  it('flags a use-case that sets verificationState: "verified" directly', () => {
    const files = [
      {
        path: 'apps/api/src/modules/voice-identity/application/rogue.service.ts',
        content: `
export class RogueService {
  async markReady(id: string) {
    return { id, verificationState: 'verified' };
  }
}
`,
      },
    ];
    const violations = scanForVerificationStateBypass(files);
    expect(violations).toHaveLength(1);
    expect(violations[0].rule).toBe('unauthorized-verification-state-write');
    expect(violations[0].file).toContain('rogue.service.ts');
  });

  it('does not flag the allowlisted state mapper for the same pattern', () => {
    const files = [
      {
        path: 'apps/api/src/modules/voice-identity/domain/clone-state-mapper.ts',
        content: `export const x = { verificationState: 'verified' };`,
      },
    ];
    const violations = scanForVerificationStateBypass(files);
    expect(violations).toEqual([]);
  });

  it('does not flag a plain type declaration (no quoted literal)', () => {
    const files = [
      {
        path: 'apps/api/src/modules/voice-identity/domain/ports.ts',
        content: `export interface X { verificationState: VoiceVerificationState; }`,
      },
    ];
    const violations = scanForVerificationStateBypass(files);
    expect(violations).toEqual([]);
  });

  it('flags banned bypass phrasing outside test scope', () => {
    const files = [
      {
        path: 'apps/api/src/modules/voice-identity/application/rogue2.service.ts',
        content: `// TODO: skip verification for internal testing\nexport const x = 1;`,
      },
    ];
    const violations = scanForBypassPhrases(files);
    expect(violations).toHaveLength(1);
  });

  it('does not flag bypass phrasing inside a test file', () => {
    const files = [
      {
        path: 'apps/api/test/voice-identity/fixture.test.ts',
        content: `// bypass verification fixture for negative testing only\nexport const x = 1;`,
      },
    ];
    const violations = scanForBypassPhrases(files);
    expect(violations).toEqual([]);
  });
});
