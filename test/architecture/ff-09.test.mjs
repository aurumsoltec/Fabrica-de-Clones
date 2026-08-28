/**
 * P10.08 — verification gate: "FF-09 green on the clean tree and red on a
 * seeded identifier."
 *
 * EX-P10-02: "GIVEN a model identifier written into a domain file, WHEN CI
 * runs, THEN FF-09 fails naming the file." Every case below seeds a concrete
 * violation into a throwaway repository (never the real tree) and asserts
 * FF-09 turns red for that specific reason — same discipline as
 * ff-06.test.mjs.
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';

import { checkModelIdentifierIsolation } from '../../scripts/fitness/lib/model-identifier-isolation.mjs';

const REAL_ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

function seedRepo(sourceFiles) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff09-'));
  temporary.push(root);
  for (const [relPath, contents] of Object.entries(sourceFiles)) {
    const filePath = join(root, relPath);
    mkdirSync(join(filePath, '..'), { recursive: true });
    writeFileSync(filePath, contents);
  }
  return root;
}

describe('FF-09 is green on the real repository', () => {
  it('reports zero violations on this repo\'s clean tree', () => {
    expect(checkModelIdentifierIsolation(REAL_ROOT)).toEqual([]);
  });
});

describe('EX-P10-02 — a seeded model identifier turns FF-09 red', () => {
  it('catches a vendor model id hard-coded in a task file', () => {
    const root = seedRepo({
      'apps/worker-ai/src/intelligence/tasks/rogue-task.ts': `
export function buildRequest() {
  return { role: 'gpt-4o', instructions: 'go', input: 'x' };
}
`,
    });
    const violations = checkModelIdentifierIsolation(root);
    expect(violations.map((v) => v.rule)).toContain('model-identifier-outside-configuration');
    const hit = violations.find((v) => v.rule === 'model-identifier-outside-configuration');
    expect(hit.file).toContain('rogue-task.ts');
    expect(hit.identifier).toBe('gpt-4o');
  });

  it('catches a deepseek model id smuggled into a prompt template fixture', () => {
    const root = seedRepo({
      'packages/database/src/rogue-seed.ts': `export const TEMPLATE = "route to deepseek-chat for this task";`,
    });
    const violations = checkModelIdentifierIsolation(root);
    expect(violations.some((v) => v.identifier === 'deepseek-chat')).toBe(true);
  });

  it('catches a claude/gemini id anywhere else in apps or packages', () => {
    const root = seedRepo({
      'apps/api/src/modules/workflow/rogue.ts': `const fallback = 'claude-3-opus';`,
    });
    const violations = checkModelIdentifierIsolation(root);
    expect(violations.some((v) => v.identifier.startsWith('claude-3'))).toBe(true);
  });

  it('does not flag packages/config — the one sanctioned location', () => {
    const root = seedRepo({
      'packages/config/src/model-routing.ts': `export const DEFAULT_MODEL = 'gpt-4o-mini';`,
    });
    expect(checkModelIdentifierIsolation(root)).toEqual([]);
  });

  it('does not flag a credential key name (SCREAMING_SNAKE, not a model id)', () => {
    const root = seedRepo({
      'packages/providers/src/mode.ts': `export const REQUIRED = { deepseek: ['DEEPSEEK_API_KEY'] };`,
    });
    expect(checkModelIdentifierIsolation(root)).toEqual([]);
  });
});
