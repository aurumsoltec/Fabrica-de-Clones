import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WorkflowGuards } from '../../src/modules/workflow/application/guards';
import { buildT01ToT07 } from '../../src/modules/workflow/application/t01-t07';
import { buildT08ToT12 } from '../../src/modules/workflow/application/t08-t12';
import { buildT13ToT16 } from '../../src/modules/workflow/application/t13-t16';
import { buildT17ToT23 } from '../../src/modules/workflow/application/t17-t23';

/**
 * P8.12 — AC-2's completeness half: "a new transition without tests fails
 * rather than passes." A no-DB unit check (unlike the class-5 suites
 * themselves, which need the ephemeral Postgres harness) that builds the
 * *real* catalog — the exact same `buildT01ToT07`/etc. calls
 * `WorkflowCatalog` (application/catalog.ts) makes, just without NestJS DI —
 * and asserts every transition id it declares has its own `describe(...)`
 * block in one of the four class-5 suites. Adding a T24 tomorrow with no
 * test for it turns this red; it can never silently pass by omission.
 */

const CLASS5_SUITE_FILES = [
  'apps/api/test/workflow/t01-t07.class5.integration.test.ts',
  'apps/api/test/workflow/t08-t12.class5.integration.test.ts',
  'apps/api/test/workflow/t13-t16.class5.integration.test.ts',
  'apps/api/test/workflow/t17-t23.class5.integration.test.ts',
];

function buildRealCatalogTransitionIds(): string[] {
  // None of WorkflowGuards' three collaborators are called while merely
  // *building* the declarations — only inside a precondition closure, which
  // never runs here — so an untyped stand-in is safe and avoids booting the
  // governance/digital-twin/voice-identity modules for a static check.
  const guards = new WorkflowGuards(
    undefined as never,
    undefined as never,
    undefined as never,
  );
  const transitions = [
    ...buildT01ToT07({ maxScriptRevisions: 5 }),
    ...buildT08ToT12({ guards, ingestionRetryBudget: 3 }),
    ...buildT13ToT16(),
    ...buildT17ToT23({ retentionDays: 90 }),
  ];
  return transitions.map((t) => t.id);
}

describe('P8.12 completeness registry — every catalog transition has explicit class-5 coverage', () => {
  it('the real catalog declares exactly the T01-T23 (+T11a/b/c) set the epic specifies', () => {
    const ids = buildRealCatalogTransitionIds();
    expect(new Set(ids).size).toBe(ids.length); // no duplicate ids
    expect(ids.sort()).toEqual(
      [
        'T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07',
        'T08', 'T09', 'T10', 'T11', 'T11a', 'T11b', 'T11c', 'T12',
        'T13', 'T14', 'T15', 'T16',
        'T17', 'T18', 'T19', 'T20', 'T21', 'T22', 'T23',
      ].sort(),
    );
  });

  it('every transition id in the real catalog has a class-5 describe block', () => {
    const ids = buildRealCatalogTransitionIds();
    const combined = CLASS5_SUITE_FILES.map((f) => readFileSync(join(process.cwd(), f), 'utf8')).join('\n');

    const missing = ids.filter((id) => {
      const describeBlock = new RegExp(`describe\\(\\s*['"\`]${id}\\b`);
      return !describeBlock.test(combined);
    });
    expect(missing, `transition(s) with no class-5 describe block: ${missing.join(', ')}`).toEqual([]);
  });
});
