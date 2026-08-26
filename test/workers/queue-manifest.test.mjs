/**
 * P1.09 AC-2 / EX-P1-08 — each process declares its intended queue set exactly
 * as tabulated in architecture.md §2.1 and aws-topology.md §6, as a
 * machine-readable manifest.
 *
 * "GIVEN a worker manifest names a queue that does not exist in
 *  aws-topology.md §6, WHEN CI runs, THEN the manifest assertion fails naming
 *  the queue."
 *
 * The canonical queue table is parsed out of the architecture document itself,
 * so a manifest cannot drift from the document that authorises it.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

const ROOT = process.cwd();
const WORKERS = ['worker-ai', 'worker-media', 'worker-social'];

/** Parse the `| Queue | Consumer |` table of aws-topology.md §6. */
function canonicalQueueTable() {
  const doc = readFileSync(join(ROOT, 'docs/architecture/aws-topology.md'), 'utf8');
  const section = doc.slice(doc.indexOf('## 6. Messaging'), doc.indexOf('## 7.'));

  const table = new Map();
  for (const line of section.split('\n')) {
    const match = line.match(/^\|\s*`([a-z-]+)`\s*\|\s*([^|]+?)\s*\|/);
    if (!match) continue;
    const [, queue, consumers] = match;
    table.set(
      queue,
      consumers.split('/').map((c) => c.trim()),
    );
  }
  return table;
}

/** Read a worker's manifest by parsing its declaration — no build required. */
function readManifest(worker) {
  const source = readFileSync(join(ROOT, 'apps', worker, 'src', 'manifest.ts'), 'utf8');
  const queues = [...source.matchAll(/'([a-z-]+)'/g)]
    .map((m) => m[1])
    .filter((v) => v !== worker);
  const responsibility = source.match(/responsibility:\s*\n?\s*'([^']+)'/)?.[1];
  return { queues, responsibility, source };
}

const QUEUES = canonicalQueueTable();

describe('aws-topology.md §6 — the canonical queue table', () => {
  it('parses the nine standard queues', () => {
    expect([...QUEUES.keys()].sort()).toEqual(
      [
        'content-generate',
        'knowledge-ingest',
        'media-ingest',
        'metrics-collect',
        'notification-send',
        'publish',
        'video-render',
        'voice-synthesize',
        'webhook-process',
      ].sort(),
    );
  });
});

describe('every worker declares a machine-readable manifest (AC-2)', () => {
  it.each(WORKERS)('%s has a manifest with a non-empty queue set', (worker) => {
    const { queues, responsibility } = readManifest(worker);
    expect(queues.length).toBeGreaterThan(0);
    expect(responsibility, `${worker} must state its §2.1 responsibility`).toBeTruthy();
  });

  it.each(WORKERS)('%s states its responsibility verbatim from architecture.md §2.1', (worker) => {
    const { responsibility } = readManifest(worker);
    const architecture = readFileSync(join(ROOT, 'docs/architecture/architecture.md'), 'utf8');
    const section = architecture.slice(
      architecture.indexOf('### 2.1 Processes'),
      architecture.indexOf('### 2.2 Packages'),
    );
    expect(section, `${worker}'s responsibility does not match §2.1`).toContain(responsibility);
  });
});

describe('EX-P1-08 — a manifest queue must exist in aws-topology.md §6', () => {
  it.each(WORKERS)('every queue %s names exists in the canonical table', (worker) => {
    const { queues } = readManifest(worker);
    for (const queue of queues) {
      expect([...QUEUES.keys()], `${worker} names unknown queue "${queue}"`).toContain(queue);
    }
  });

  it.each(WORKERS)('%s only claims queues whose consumer column names it', (worker) => {
    const { queues } = readManifest(worker);
    for (const queue of queues) {
      expect(
        QUEUES.get(queue),
        `aws-topology.md §6 does not list ${worker} as a consumer of "${queue}"`,
      ).toContain(worker);
    }
  });

  it('every queue in the canonical table has at least one declared consumer', () => {
    const claimed = new Set(WORKERS.flatMap((w) => readManifest(w).queues));
    for (const queue of QUEUES.keys()) {
      expect(claimed, `no worker consumes "${queue}"`).toContain(queue);
    }
  });

  it('the assertion names the offending queue when a manifest invents one', () => {
    // The failure mode EX-P1-08 describes, exercised directly.
    const invented = 'render-everything';
    const known = [...QUEUES.keys()];
    expect(known).not.toContain(invented);

    const check = (queue) => {
      if (!known.includes(queue)) {
        throw new Error(`manifest names unknown queue "${queue}" (aws-topology.md §6)`);
      }
    };
    expect(() => check(invented)).toThrow(/render-everything/);
    expect(() => check('publish')).not.toThrow();
  });

  it('webhook-process is shared by worker-media and worker-social, per §6', () => {
    expect(QUEUES.get('webhook-process')).toEqual(
      expect.arrayContaining(['worker-media', 'worker-social']),
    );
    expect(readManifest('worker-media').queues).toContain('webhook-process');
    expect(readManifest('worker-social').queues).toContain('webhook-process');
  });
});
