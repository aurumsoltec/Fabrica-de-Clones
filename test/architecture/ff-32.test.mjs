/**
 * P11.10 — verification gate: "FF-32 green; class 10 ingestion-failure case
 * green" (static half).
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';

import { checkNoIngestionBillableRetrigger } from '../../scripts/fitness/lib/no-ingestion-billable-retrigger.mjs';

const REAL_ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

function seedRepo(sourceFiles) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff32-'));
  temporary.push(root);
  for (const [relPath, contents] of Object.entries(sourceFiles)) {
    const filePath = join(root, relPath);
    mkdirSync(join(filePath, '..'), { recursive: true });
    writeFileSync(filePath, contents);
  }
  return root;
}

describe('FF-32 is green on the real repository', () => {
  it('reports zero violations on this repo\'s clean tree', () => {
    expect(checkNoIngestionBillableRetrigger(REAL_ROOT)).toEqual([]);
  });
});

describe('AC-1..AC-3 — a re-render or reversal path in ingestion/reconciliation turns FF-32 red', () => {
  it('catches a .submit( call inside an ingestion-named file', () => {
    const root = seedRepo({
      'apps/worker-media/src/media/rogue-ingest.ts': `
export async function retryOnFailure(provider, request) {
  return provider.submit(request);
}
`,
    });
    const violations = checkNoIngestionBillableRetrigger(root);
    expect(violations.some((v) => v.rule === 'render-submit-in-ingestion-path')).toBe(true);
  });

  it('catches a new GenerationAttempt construction inside a reconciler-named file', () => {
    const root = seedRepo({
      'apps/worker-media/src/media/rogue-reconciler.ts': `
export async function rerender(tx) {
  await tx.client.query('INSERT INTO generation_attempt (id) VALUES ($1)', ['x']);
}
`,
    });
    const violations = checkNoIngestionBillableRetrigger(root);
    expect(violations.some((v) => v.rule === 'new-generation-attempt-in-ingestion-path')).toBe(true);
  });

  it('catches a releaseUsage( call inside an ingestion-named file', () => {
    const root = seedRepo({
      'apps/worker-media/src/media/rogue-ingest-release.ts': `
import { releaseUsage } from '@vyra/database';
export async function onFailure(tx, input) { await releaseUsage(tx, input); }
`,
    });
    const violations = checkNoIngestionBillableRetrigger(root);
    expect(violations.some((v) => v.rule === 'usage-release-in-ingestion-path')).toBe(true);
  });

  it('does not flag a file outside the ingestion/reconciliation surface', () => {
    const root = seedRepo({
      'apps/worker-media/src/media/video-render.ts': `
export async function submitRender(provider, request) { return provider.submit(request); }
`,
    });
    expect(checkNoIngestionBillableRetrigger(root)).toEqual([]);
  });
});
