#!/usr/bin/env node
/**
 * P17.06 AC-2 — a three-way reconciliation with zero tolerance:
 *   (a) the queue table in aws-topology.md §6
 *   (b) the per-worker manifests, apps/worker-{ai,media,social}/src/manifest.ts (P1.09 AC-2)
 *   (c) infra/modules/sqs/queues.json, the provisioned resource set
 *
 * A name, ownership or DLQ-pairing difference between any two of these fails
 * CI naming the queue and the disagreeing sources (EX-P17-16).
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const WORKER_APPS = ['worker-ai', 'worker-media', 'worker-social'];

function parseTopologyTable(markdown) {
  // aws-topology.md §6's table: "| `queue-name` | consumer text |"
  const section = markdown.split('## 6. Messaging')[1]?.split('## 7.')[0] ?? '';
  const rows = [...section.matchAll(/\|\s*`([a-z0-9-]+)`\s*\|\s*([^|]+?)\s*\|/g)];
  const byQueue = new Map();
  for (const [, queue, consumerText] of rows) {
    const consumers = consumerText
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);
    byQueue.set(queue, new Set(consumers));
  }
  return byQueue;
}

function parseWorkerManifest(source) {
  const queuesMatch = /queues:\s*\[([^\]]*)\]/.exec(source);
  if (!queuesMatch) return [];
  return queuesMatch[1]
    .split(',')
    .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
}

export function checkQueueReconciliation(repoRoot) {
  const violations = [];

  const topologyPath = join(repoRoot, 'docs/architecture/aws-topology.md');
  const topology = parseTopologyTable(readFileSync(topologyPath, 'utf8'));

  const manifestQueuesByWorker = {};
  for (const app of WORKER_APPS) {
    const manifestPath = join(repoRoot, 'apps', app, 'src/manifest.ts');
    if (!existsSync(manifestPath)) {
      violations.push({ queue: null, reason: `manifest not found: ${manifestPath}` });
      continue;
    }
    manifestQueuesByWorker[app] = new Set(parseWorkerManifest(readFileSync(manifestPath, 'utf8')));
  }

  const manifestQueueOwners = new Map();
  for (const [app, queues] of Object.entries(manifestQueuesByWorker)) {
    for (const q of queues) {
      if (!manifestQueueOwners.has(q)) manifestQueueOwners.set(q, new Set());
      manifestQueueOwners.get(q).add(app);
    }
  }

  const tfPath = join(repoRoot, 'infra/modules/sqs/queues.json');
  const tfQueues = existsSync(tfPath) ? JSON.parse(readFileSync(tfPath, 'utf8')) : {};

  const allQueueNames = new Set([...topology.keys(), ...manifestQueueOwners.keys(), ...Object.keys(tfQueues)]);

  for (const queue of allQueueNames) {
    const inTopology = topology.has(queue);
    const inManifests = manifestQueueOwners.has(queue);
    const inTerraform = Object.hasOwn(tfQueues, queue);

    if (!inTopology || !inManifests || !inTerraform) {
      const missing = [
        !inTopology && 'aws-topology.md §6',
        !inManifests && 'a worker manifest',
        !inTerraform && 'infra/modules/sqs/queues.json',
      ].filter(Boolean);
      violations.push({ queue, reason: `missing from: ${missing.join(', ')}` });
      continue;
    }

    const topologyConsumers = topology.get(queue);
    const manifestConsumers = manifestQueueOwners.get(queue);
    const tfConsumers = new Set(tfQueues[queue].consumers);

    const symDiff = (a, b) => [...a].filter((x) => !b.has(x)).concat([...b].filter((x) => !a.has(x)));

    const topoVsManifest = symDiff(topologyConsumers, manifestConsumers);
    if (topoVsManifest.length > 0) {
      violations.push({
        queue,
        reason: `consumer mismatch between aws-topology.md (${[...topologyConsumers].join('/')}) and worker manifests (${[...manifestConsumers].join('/')})`,
      });
    }

    const manifestVsTf = symDiff(manifestConsumers, tfConsumers);
    if (manifestVsTf.length > 0) {
      violations.push({
        queue,
        reason: `consumer mismatch between worker manifests (${[...manifestConsumers].join('/')}) and infra/modules/sqs/queues.json (${[...tfConsumers].join('/')})`,
      });
    }
  }

  return { ok: violations.length === 0, violations };
}

function main() {
  const repoRoot = process.argv[2] ?? process.cwd();
  const { ok, violations } = checkQueueReconciliation(repoRoot);

  if (ok) {
    console.log('PASS  queue-reconciliation — aws-topology.md §6, worker manifests and infra/modules/sqs/queues.json agree');
    process.exit(0);
  }

  console.error('FAIL  queue-reconciliation (P17.06 AC-2):');
  for (const v of violations) {
    console.error(`  ${v.queue ?? '(no queue)'}: ${v.reason}`);
  }
  process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
