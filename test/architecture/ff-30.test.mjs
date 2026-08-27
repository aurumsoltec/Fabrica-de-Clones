/**
 * P5.07 verification gate — "FF-30 green on the clean tree and red on a
 * seeded unguarded path." Mirrors test/architecture/ff-17.test.mjs and
 * ff-04.test.mjs's own philosophy: a check that has never been observed
 * failing is not a check.
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';
import { analyzeGenerationEntryPoints } from '../../scripts/fitness/lib/generation-entry-point.mjs';

const REPO_ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

function seedTree(files) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff30-'));
  temporary.push(root);
  const base = join(root, 'apps', 'api', 'src');
  for (const [rel, contents] of Object.entries(files)) {
    const path = join(base, rel);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, contents);
  }
  return root;
}

describe('FF-30 — the real repository (clean tree)', () => {
  it('passes: today there are zero generation entry points (P11 has not shipped one yet)', () => {
    const { entryPoints, violations } = analyzeGenerationEntryPoints(REPO_ROOT);
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
    expect(entryPoints).toEqual([]);
  });
});

describe('EX-P5-02 — a seeded generation entry point with no consent guard turns FF-30 red, naming the path', () => {
  it('a @GenerationEntryPoint method with no @ConsentGuarded() is a violation', () => {
    const root = seedTree({
      'modules/render/application/render.service.ts': `
import { GenerationEntryPoint } from '../../../common/guards/generation-entry-point.decorator';

export class RenderService {
  @GenerationEntryPoint('video')
  async submitRender() {
    return { ok: true };
  }
}
`,
    });
    const { violations } = analyzeGenerationEntryPoints(root);
    expect(violations).toHaveLength(1);
    expect(violations[0].rule).toBe('missing-consent-guard');
    expect(violations[0].message).toContain('submitRender');
    expect(violations[0].message).toContain('video');
  });

  it('the same entry point passes once @ConsentGuarded() is declared beside it', () => {
    const root = seedTree({
      'modules/render/application/render.service.ts': `
import { GenerationEntryPoint, ConsentGuarded } from '../../../common/guards/generation-entry-point.decorator';

export class RenderService {
  @GenerationEntryPoint('video')
  @ConsentGuarded()
  async submitRender() {
    return { ok: true };
  }
}
`,
    });
    const { violations, entryPoints } = analyzeGenerationEntryPoints(root);
    expect(violations).toEqual([]);
    expect(entryPoints).toEqual([{ file: expect.stringContaining('render.service.ts'), kind: 'video', handler: 'submitRender', guarded: true }]);
  });

  it('covers voice synthesis and video render independently (AC-3) — one guarded, one not', () => {
    const root = seedTree({
      'modules/render/application/render.service.ts': `
import { GenerationEntryPoint, ConsentGuarded } from '../../../common/guards/generation-entry-point.decorator';

export class RenderService {
  @GenerationEntryPoint('voice')
  @ConsentGuarded()
  async submitVoice() {
    return { ok: true };
  }

  @GenerationEntryPoint('video')
  async submitVideo() {
    return { ok: true };
  }
}
`,
    });
    const { violations } = analyzeGenerationEntryPoints(root);
    expect(violations).toHaveLength(1);
    expect(violations[0].message).toContain('submitVideo');
    expect(violations[0].message).not.toContain('submitVoice');
  });

  it('a decorator usage example inside a comment is not mistaken for a real entry point', () => {
    const root = seedTree({
      'modules/render/application/render.service.ts': `
/**
 * Example: @GenerationEntryPoint('video') paired with @ConsentGuarded().
 */
export class RenderService {
  async submitRender() {
    return { ok: true };
  }
}
`,
    });
    const { violations, entryPoints } = analyzeGenerationEntryPoints(root);
    expect(violations).toEqual([]);
    expect(entryPoints).toEqual([]);
  });
});
