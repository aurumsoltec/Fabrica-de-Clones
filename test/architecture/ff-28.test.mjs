/**
 * P7.09 verification gate — "FF-28 green on the clean tree and red on the
 * seeded omission" (EX-P7-09a).
 *
 * No real generation path exists yet (`GENERATION_PATHS` is empty until
 * P11), so the seeded cases drive the checker against a throwaway registry
 * file rather than the real one — mirroring `ff-24.test.mjs`'s fixture
 * approach for the same reason.
 */
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { checkGenerationIdempotency } from '../../scripts/fitness/lib/generation-idempotency.mjs';

const REPO_ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

function seedRegistry(source) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff28-'));
  temporary.push(root);
  const file = join(root, 'generation-paths.ts');
  writeFileSync(file, source);
  return file;
}

describe('FF-28 is green on the real (empty) registry', () => {
  it('reports no violation', () => {
    const registry = join(
      REPO_ROOT, 'packages', 'contracts', 'src', 'generation', 'generation-paths.ts',
    );
    expect(checkGenerationIdempotency(registry)).toEqual([]);
  });
});

describe('a well-formed declared path is green', () => {
  it('passes with a closed-set surface', () => {
    const registry = seedRegistry(`
export const GENERATION_PATHS = [
  { name: 'voiceSynthesis', idempotencySurface: 'voice-synthesis' },
];
`);
    expect(checkGenerationIdempotency(registry)).toEqual([]);
  });
});

describe('AC-1 / EX-P7-09a — a generation path with no declared idempotency key fails, naming the path', () => {
  it('turns red when idempotencySurface is empty', () => {
    const registry = seedRegistry(`
export const GENERATION_PATHS = [
  { name: 'voiceSynthesis', idempotencySurface: '' },
];
`);
    const violations = checkGenerationIdempotency(registry);
    expect(violations.map((v) => v.rule)).toContain('missing-idempotency-key');
    expect(violations[0].path).toBe('voiceSynthesis');
  });
});

describe('AC-2 — an ad hoc idempotency key (not an enforced surface) fails FF-28', () => {
  it('turns red when the surface is not in the closed set', () => {
    const registry = seedRegistry(`
export const GENERATION_PATHS = [
  { name: 'briefingGeneration', idempotencySurface: 'made-up-key' },
];
`);
    const violations = checkGenerationIdempotency(registry);
    expect(violations.map((v) => v.rule)).toContain('ad-hoc-idempotency-key');
    expect(violations[0].path).toBe('briefingGeneration');
    expect(violations[0].message).toContain('made-up-key');
  });
});

describe('a missing registry file fails outright', () => {
  it('reports no-registry', () => {
    const violations = checkGenerationIdempotency(join(tmpdir(), 'does-not-exist-generation-paths.ts'));
    expect(violations.map((v) => v.rule)).toEqual(['no-registry']);
  });
});

describe('multiple declared paths are each checked independently', () => {
  it('names every offending path, not just the first', () => {
    const registry = seedRegistry(`
export const GENERATION_PATHS = [
  { name: 'good', idempotencySurface: 'video-render' },
  { name: 'bad1', idempotencySurface: '' },
  { name: 'bad2', idempotencySurface: 'nonsense' },
];
`);
    const violations = checkGenerationIdempotency(registry);
    expect(violations.map((v) => v.path).sort()).toEqual(['bad1', 'bad2']);
  });
});
