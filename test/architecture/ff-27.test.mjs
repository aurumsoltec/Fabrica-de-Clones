/**
 * P10.09 — verification gate: "FF-27 green; class 13 injection containment
 * green" (static half only — the dynamic corpus test is
 * test/security/ff-27.test.mjs under `pnpm test:integration`).
 *
 * AC-1: "FF-27 fails when prompt assembly occurs outside the P10.01
 * builder." AC-4: "A new task added without going through the builder fails
 * the check." Every case below seeds a concrete violation into a throwaway
 * repository — same discipline as ff-06.test.mjs / ff-09.test.mjs.
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';

import { checkPromptInjectionContainment, SANCTIONED_WRITERS } from '../../scripts/fitness/lib/prompt-injection-containment.mjs';

const REAL_ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

function seedRepo(sourceFiles) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff27-'));
  temporary.push(root);
  for (const [relPath, contents] of Object.entries(sourceFiles)) {
    const filePath = join(root, relPath);
    mkdirSync(join(filePath, '..'), { recursive: true });
    writeFileSync(filePath, contents);
  }
  return root;
}

describe('FF-27 (static half) is green on the real repository', () => {
  it('reports zero violations on this repo\'s clean tree', () => {
    expect(checkPromptInjectionContainment(REAL_ROOT)).toEqual([]);
  });
});

describe('AC-1, AC-4 — a task that bypasses the builder turns FF-27 red', () => {
  it('a new task calling .complete() with a hand-built instructions string is caught', () => {
    const root = seedRepo({
      'apps/worker-ai/src/intelligence/tasks/rogue-task.ts': `
export async function runRogueTask(provider) {
  return provider.complete({
    role: 'default',
    instructions: 'You are a helpful assistant. ' + untrustedClientText,
    input: '',
  });
}
`,
    });
    const violations = checkPromptInjectionContainment(root);
    expect(violations.map((v) => v.rule)).toContain('prompt-assembly-outside-context-builder');
    const hit = violations.find((v) => v.rule === 'prompt-assembly-outside-context-builder');
    expect(hit.file).toContain('rogue-task.ts');
  });

  it('a task that passes the template body directly (not through assembleContext) is caught', () => {
    const root = seedRepo({
      'apps/worker-ai/src/intelligence/tasks/rogue-task-2.ts': `
export async function runRogueTask(provider, templateBody) {
  return provider.complete({ role: 'default', instructions: templateBody, input: '' });
}
`,
    });
    const violations = checkPromptInjectionContainment(root);
    expect(violations.length).toBeGreaterThan(0);
  });

  it('does not flag the sanctioned router forwarding the builder\'s own output', () => {
    const root = seedRepo({
      'apps/worker-ai/src/intelligence/model-router.ts': `
export async function routeAndComplete(provider, assembled) {
  return provider.complete({ role: 'default', instructions: assembled.instructions, input: assembled.input });
}
`,
    });
    expect(checkPromptInjectionContainment(root)).toEqual([]);
    expect(SANCTIONED_WRITERS).toContain('apps/worker-ai/src/intelligence/model-router.ts');
  });
});
