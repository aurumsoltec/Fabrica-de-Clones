import type { QueueManifest } from './runtime';

/**
 * Machine-readable process manifest (P1.09 AC-2) — not a comment, so `P7.04`
 * and `P17` consume one source instead of two.
 *
 * Responsibility: architecture.md §2.1, verbatim.
 * Queues: aws-topology.md §6, "Consumer = worker-social"; `webhook-process` is
 * shared with worker-media ("worker-media / worker-social").
 */
export const manifest: QueueManifest = {
  process: 'worker-social',
  responsibility: 'Publication, token refresh, performance collection.',
  queues: ['publish', 'metrics-collect', 'webhook-process', 'notification-send'],
};
