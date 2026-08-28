import type { WorkerConfig } from '@vyra/config';

/**
 * Typed media-pipeline configuration, derived once from `WorkerConfig`
 * (FF-13), mirroring `apps/worker-ai/src/knowledge/config.ts`'s convention.
 */
export interface MediaConfig {
  /** T11a/T11b — P7 (`INGESTION_RETRY_BUDGET`), reused rather than duplicated (P11.06 AC-2). */
  ingestionRetryBudget: number;
  reconciliationBatchLimit: number;
  reconciliationStuckAfterMs: number;
  providerTimeoutMs: number;
}

export function buildMediaConfig(config: WorkerConfig): MediaConfig {
  return {
    ingestionRetryBudget: config.INGESTION_RETRY_BUDGET,
    reconciliationBatchLimit: config.MEDIA_RECONCILIATION_BATCH_LIMIT,
    reconciliationStuckAfterMs: config.MEDIA_RECONCILIATION_STUCK_AFTER_MS,
    providerTimeoutMs: config.MEDIA_PROVIDER_TIMEOUT_MS,
  };
}
