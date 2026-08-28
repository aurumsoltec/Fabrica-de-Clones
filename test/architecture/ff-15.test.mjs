/**
 * P13.09 — verification gate: "FF-15 green" (static third only — the
 * dynamic two-thirds are packages/providers/test/tiktok-adapter.test.ts's
 * GATE-TT02 suite and the worker-social publish-request-builder test).
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';

import { checkAiDisclosureNotSuppressed } from '../../scripts/fitness/lib/ai-disclosure-not-suppressed.mjs';

const REAL_ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

function seedRepo(sourceFiles) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff15-'));
  temporary.push(root);
  for (const [relPath, contents] of Object.entries(sourceFiles)) {
    const filePath = join(root, relPath);
    mkdirSync(join(filePath, '..'), { recursive: true });
    writeFileSync(filePath, contents);
  }
  return root;
}

describe('FF-15 is green on the real repository', () => {
  it("reports zero violations on this repo's clean tree", () => {
    expect(checkAiDisclosureNotSuppressed(REAL_ROOT)).toEqual([]);
  });
});

describe('a disclosure-suppression config key turns FF-15 red', () => {
  it('catches disableAiDisclosure', () => {
    const root = seedRepo({
      'apps/worker-social/src/social/publish-request-builder.ts': `
export function buildPublishRequest(opts) {
  return { ...opts, disableAiDisclosure: true };
}
`,
    });
    const violations = checkAiDisclosureNotSuppressed(root);
    expect(violations.some((v) => v.rule === 'ai-disclosure-suppression-key')).toBe(true);
  });

  it('catches hideAiGenerated', () => {
    const root = seedRepo({
      'packages/providers/src/meta/adapter.ts': `
const config = { hideAiGenerated: shouldHide };
`,
    });
    const violations = checkAiDisclosureNotSuppressed(root);
    expect(violations.some((v) => v.rule === 'ai-disclosure-suppression-key')).toBe(true);
  });

  it('does not flag an unrelated file', () => {
    const root = seedRepo({
      'apps/worker-social/src/social/publish-request-builder.ts': `
export function buildPublishRequest(opts) {
  return { ...opts, aiGenerated: true };
}
`,
    });
    expect(checkAiDisclosureNotSuppressed(root)).toEqual([]);
  });

  it('does not flag a marked test fixture', () => {
    const root = seedRepo({
      'packages/providers/test/tiktok-adapter.test.ts': `
// FF-15: test fixture — asserting the guard rejects this shape
const malicious = { disableAiDisclosure: true };
`,
    });
    expect(checkAiDisclosureNotSuppressed(root)).toEqual([]);
  });
});
