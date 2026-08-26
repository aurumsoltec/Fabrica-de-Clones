import type { QueueManifest } from './runtime';

/**
 * Machine-readable process manifest (P1.09 AC-2) — not a comment, so `P7.04`
 * and `P17` consume one source instead of two.
 *
 * Responsibility: architecture.md §2.1, verbatim.
 * Queues: aws-topology.md §6, "Consumer = worker-ai".
 */
export const manifest: QueueManifest = {
  process: 'worker-ai',
  responsibility:
    'Briefing, script, caption, brand-compliance generation; knowledge ingestion and embedding.',
  queues: ['knowledge-ingest', 'content-generate'],
};
