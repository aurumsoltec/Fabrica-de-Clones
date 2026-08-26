import type { QueueManifest } from './runtime';

/**
 * Machine-readable process manifest (P1.09 AC-2) — not a comment, so `P7.04`
 * and `P17` consume one source instead of two.
 *
 * Responsibility: architecture.md §2.1, verbatim.
 * Queues: aws-topology.md §6, "Consumer = worker-media"; `webhook-process` is
 * shared with worker-social ("worker-media / worker-social").
 */
export const manifest: QueueManifest = {
  process: 'worker-media',
  responsibility:
    'Voice synthesis, video render submission, provider polling, media ingestion to S3.',
  queues: ['voice-synthesize', 'video-render', 'media-ingest', 'webhook-process'],
};
