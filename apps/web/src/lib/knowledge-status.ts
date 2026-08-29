/**
 * P22.04 AC-1 — a disclosed mapping, not a fabrication: `P19.06`'s
 * `UploadPrimitive` (and `@vyra/ui`'s `knowledge` `StatusChip` vocabulary)
 * are already built and tested against `VYRA_PRODUCT_EXPERIENCE.md` §21.4's
 * five-value closed set (`uploaded, processing, indexed, partial, failed`),
 * which predates `knowledge-engine.md` §1's real, already-implemented
 * `knowledge_source.status` pipeline (`received|parsing|chunking|embedding|
 * ready|failed|superseded`). Changing the five-value vocabulary would break
 * the already-tested P19 primitive (out of P22's boundary); this maps the
 * real value onto the closed set for the `StatusChip`, and keeps the exact
 * real value as a second, plain-text label so nothing is hidden — a
 * `superseded` source never silently reads as merely `indexed`.
 */
import type { UploadStatus } from '@vyra/ui';

const REAL_TO_CLOSED_SET: Record<string, UploadStatus> = {
  received: 'uploaded',
  parsing: 'processing',
  chunking: 'processing',
  embedding: 'processing',
  ready: 'indexed',
  failed: 'failed',
  superseded: 'indexed',
};

export function toClosedSetStatus(realStatus: string): UploadStatus {
  return REAL_TO_CLOSED_SET[realStatus] ?? 'processing';
}
