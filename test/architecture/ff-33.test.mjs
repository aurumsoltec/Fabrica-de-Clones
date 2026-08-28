/**
 * P12.05 — verification gate: "FF-33 green; class 10 ingestion-failure case
 * green" (static half only — the dynamic MANUAL/AUTO matrix is
 * apps/api/test/workflow/ff-33-qa-not-skippable.integration.test.ts).
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';

import { checkQaNotSkippable } from '../../scripts/fitness/lib/qa-not-skippable.mjs';

const REAL_ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

function seedRepo(sourceFiles) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff33-'));
  temporary.push(root);
  for (const [relPath, contents] of Object.entries(sourceFiles)) {
    const filePath = join(root, relPath);
    mkdirSync(join(filePath, '..'), { recursive: true });
    writeFileSync(filePath, contents);
  }
  return root;
}

describe('FF-33 is green on the real repository', () => {
  it('reports zero violations on this repo\'s clean tree', () => {
    expect(checkQaNotSkippable(REAL_ROOT)).toEqual([]);
  });
});

describe('a T13 guard reading the client approval policy turns FF-33 red', () => {
  it('catches videoApprovalActorAllowed smuggled into T13', () => {
    const root = seedRepo({
      'apps/api/src/modules/workflow/application/t13-t16.ts': `
const T13: TransitionDeclaration<T13Input> = {
  id: 'T13',
  actor: (actor, ctx) => videoApprovalActorAllowed(actor, ctx.tx),
};
const T14: TransitionDeclaration<T14Input> = {
  id: 'T14',
};
`,
    });
    const violations = checkQaNotSkippable(root);
    expect(violations.some((v) => v.rule === 'qa-guard-reads-approval-policy')).toBe(true);
  });

  it('catches a direct tenant_approval_policy read inside T13\'s own precondition', () => {
    const root = seedRepo({
      'apps/api/src/modules/workflow/application/t13-t16.ts': `
const T13: TransitionDeclaration<T13Input> = {
  precondition: async (ctx) => {
    const policy = await ctx.tx.client.query('SELECT * FROM tenant_approval_policy WHERE tenant_id = $1', [ctx.tx.tenantId]);
    return ok();
  },
};
const T14: TransitionDeclaration<T14Input> = {
  id: 'T14',
};
`,
    });
    const violations = checkQaNotSkippable(root);
    expect(violations.some((v) => v.rule === 'qa-guard-reads-approval-policy')).toBe(true);
  });

  it('does not flag a clean T13 that only checks the QA-record verdict', () => {
    const root = seedRepo({
      'apps/api/src/modules/workflow/application/t13-t16.ts': `
const T13: TransitionDeclaration<T13Input> = {
  actor: (actor) => actor.kind === 'user' && actor.roles.includes('QA_REVIEWER'),
};
const T14: TransitionDeclaration<T14Input> = {
  id: 'T14',
};
`,
    });
    expect(checkQaNotSkippable(root)).toEqual([]);
  });
});
