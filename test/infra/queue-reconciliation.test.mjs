import { describe, it, expect } from 'vitest';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFileSync, mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { checkQueueReconciliation } from '../../scripts/infra/check-queue-reconciliation.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, '..', '..');

describe('P17.06 AC-2 — three-way queue reconciliation', () => {
  it('the real repo (aws-topology.md §6, worker manifests, queues.json) reconciles with zero difference', () => {
    const { ok, violations } = checkQueueReconciliation(REPO_ROOT);
    expect(ok, JSON.stringify(violations)).toBe(true);
  });

  it('EX-P17-16: a queue renamed in Terraform but not in the worker manifest fails, naming the disagreeing sources', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vyra-queue-recon-'));
    try {
      mkdirSync(join(dir, 'docs/architecture'), { recursive: true });
      mkdirSync(join(dir, 'apps/worker-ai/src'), { recursive: true });
      mkdirSync(join(dir, 'apps/worker-media/src'), { recursive: true });
      mkdirSync(join(dir, 'apps/worker-social/src'), { recursive: true });
      mkdirSync(join(dir, 'infra/modules/sqs'), { recursive: true });

      writeFileSync(
        join(dir, 'docs/architecture/aws-topology.md'),
        [
          '## 6. Messaging',
          '',
          '| Queue | Consumer |',
          '|---|---|',
          '| `knowledge-ingest` | worker-ai |',
          '',
          '## 7. Environments',
        ].join('\n'),
      );
      writeFileSync(
        join(dir, 'apps/worker-ai/src/manifest.ts'),
        "export const manifest = { process: 'worker-ai', queues: ['knowledge-ingest'] };",
      );
      writeFileSync(join(dir, 'apps/worker-media/src/manifest.ts'), "export const manifest = { process: 'worker-media', queues: [] };");
      writeFileSync(join(dir, 'apps/worker-social/src/manifest.ts'), "export const manifest = { process: 'worker-social', queues: [] };");
      // Seeded violation: Terraform renamed the queue, the manifest did not.
      writeFileSync(
        join(dir, 'infra/modules/sqs/queues.json'),
        JSON.stringify({ 'knowledge-ingest-v2': { consumers: ['worker-ai'], p99HandlerSeconds: 60, maxReceiveCount: 5 } }),
      );

      const { ok, violations } = checkQueueReconciliation(dir);
      expect(ok).toBe(false);
      expect(violations.some((v) => v.queue === 'knowledge-ingest')).toBe(true);
      expect(violations.some((v) => v.queue === 'knowledge-ingest-v2')).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
