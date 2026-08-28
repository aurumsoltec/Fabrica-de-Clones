/**
 * P14.07 — verification gate: "FF-16 green on the clean tree and red on a
 * seeded synchronous provider call in a performance handler" (static half
 * only — the dynamic zero-call assertion is `apps/api/test/performance/
 * performance-read.integration.test.ts`).
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';

import { checkPerformanceNoProviderCall } from '../../scripts/fitness/lib/performance-no-provider-call.mjs';

const REAL_ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

function seedRepo(sourceFiles) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff16-'));
  temporary.push(root);
  for (const [relPath, contents] of Object.entries(sourceFiles)) {
    const filePath = join(root, relPath);
    mkdirSync(join(filePath, '..'), { recursive: true });
    writeFileSync(filePath, contents);
  }
  return root;
}

describe('FF-16 is green on the real repository', () => {
  it("reports zero violations on this repo's clean tree", () => {
    expect(checkPerformanceNoProviderCall(REAL_ROOT)).toEqual([]);
  });
});

describe('a performance handler importing @vyra/providers turns FF-16 red', () => {
  it('catches a direct PublishingProvider import', () => {
    const root = seedRepo({
      'apps/api/src/modules/performance/infrastructure/performance.controller.ts': `
import type { PublishingProvider } from '@vyra/providers';
export class PerformanceController {}
`,
    });
    const violations = checkPerformanceNoProviderCall(root);
    expect(violations.some((v) => v.rule === 'provider-import-in-performance-module')).toBe(true);
  });

  it('catches an import buried in the application layer, not only the controller', () => {
    const root = seedRepo({
      'apps/api/src/modules/performance/application/performance.service.ts': `
import { resolvePublishingProvider } from '@vyra/providers';
export class PerformanceService {}
`,
    });
    const violations = checkPerformanceNoProviderCall(root);
    expect(violations.some((v) => v.rule === 'provider-import-in-performance-module')).toBe(true);
  });

  it('does not flag a clean module reading only from @vyra/database', () => {
    const root = seedRepo({
      'apps/api/src/modules/performance/application/performance.service.ts': `
import { listPerformanceSnapshots } from '@vyra/database';
export class PerformanceService {}
`,
    });
    expect(checkPerformanceNoProviderCall(root)).toEqual([]);
  });

  it('does not flag an unrelated module importing @vyra/providers', () => {
    const root = seedRepo({
      'apps/api/src/modules/social-connections/application/social-connections.service.ts': `
import type { PublishingProvider } from '@vyra/providers';
`,
    });
    expect(checkPerformanceNoProviderCall(root)).toEqual([]);
  });
});
