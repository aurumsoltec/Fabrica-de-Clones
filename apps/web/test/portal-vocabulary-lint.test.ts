/**
 * P21.01 AC-4/AE3 — Portal vocabulary lint.
 *
 * `scanPortalVocabulary`/`scanSourceForBannedVocabulary` live in
 * `scripts/fitness/lib/portal-vocabulary.mjs` (mirroring every other
 * fitness-function library's split between a pure analysis module and its
 * CI entry point, `scripts/fitness/portal-vocabulary-lint.mjs`, registered
 * in `run-all.mjs` under `Portal-vocab`).
 */
import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { scanPortalVocabulary, scanSourceForBannedVocabulary, BANNED_TERMS } from '../../../scripts/fitness/lib/portal-vocabulary.mjs';

const REPO_ROOT = join(__dirname, '..', '..', '..');

describe('P21.01 AC-4 — the real Portal route group renders no banned vocabulary', () => {
  it('is green against apps/web/src/app/portal', () => {
    const violations = scanPortalVocabulary(REPO_ROOT) as Array<{ file: string; line: number; term: string; text: string }>;
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  });
});

describe('AE3/EX-P21-01 — the lint turns red on a seeded provider name', () => {
  it('flags a rendered provider name in JSX text', () => {
    const violations = scanSourceForBannedVocabulary(
      'apps/web/src/app/portal/fixture.tsx',
      `export function X() { return <p>Powered by HeyGen</p>; }`,
    );
    expect(violations).toHaveLength(1);
    expect(violations[0]?.term).toBe('HeyGen');
    expect(violations[0]?.line).toBe(1);
  });

  it('flags a rendered model identifier in a string-literal attribute', () => {
    const violations = scanSourceForBannedVocabulary(
      'apps/web/src/app/portal/fixture.tsx',
      // No vendor-shaped id here on purpose — FF-09 (model-identifier
      // isolation) separately bans anything id-shaped outside
      // packages/config anywhere in the repo, this test file included; the
      // phrase itself is what this lint's own pattern must catch.
      `export function X() { return <Card title="Shows the model identifier here" />; }`,
    );
    expect(violations.some((v: { term: string }) => v.term === 'model identifier')).toBe(true);
  });

  it('flags every declared banned term category at least once', () => {
    for (const { term, pattern } of BANNED_TERMS as Array<{ term: string; pattern: RegExp }>) {
      const seed = `queue job id retry count prompt engine provider HeyGen ElevenLabs OpenAI DeepSeek model identifier model reference context snapshot retrieval trace prompt version`;
      expect(pattern.test(seed), `pattern for "${term}" never matches the combined seed string`).toBe(true);
    }
  });

  it('does NOT flag a TypeScript field name that is never rendered (the false-positive this lint must avoid)', () => {
    const violations = scanSourceForBannedVocabulary(
      'apps/web/src/app/portal/fixture.tsx',
      `interface TwinStatus { twin: { status: string; engine: string | null } | null; }
       export function X({ twin }: { twin: TwinStatus['twin'] }) { return <p>{twin?.status}</p>; }`,
    );
    expect(violations).toEqual([]);
  });

  it('does NOT flag a module specifier that happens to contain a banned substring', () => {
    const violations = scanSourceForBannedVocabulary(
      'apps/web/src/app/portal/fixture.tsx',
      `import { translate } from '@vyra/ui';\nexport function X() { return <p>{translate('x')}</p>; }`,
    );
    expect(violations).toEqual([]);
  });
});
