import type { WorkerConfig } from '@vyra/config';

/**
 * Typed social-publishing configuration, derived once from `WorkerConfig`
 * (FF-13), mirroring `apps/worker-media/src/media/config.ts`'s convention.
 */
export interface PerformanceCollectionWindow {
  bucket: string;
  offsetMs: number;
}

export interface SocialConfig {
  dispatcherIntervalMs: number;
  dispatcherClaimLimit: number;
  tokenRefreshWindowMs: number;
  refreshBatchLimit: number;
  instagramDailyPostLimit: number;
  tiktokUnauditedDailyUserLimit: number;
  /** GATE-TT01 — until true, TikTok publish is forced SELF_ONLY. */
  tiktokAudited: boolean;
  /** GATE-TT02 — until true, an AI-generated TikTok publish is blocked. */
  tiktokAigcFieldResolved: boolean;
  /** P14.02 AC-1/AC-2 — the collection windows, relative to publication time. */
  performanceCollectionWindows: PerformanceCollectionWindow[];
  /** P14.05 AC-2 — how long past a window's due time collection keeps retrying. */
  performanceCollectionRetryBudgetMs: number;
  performanceCollectorBatchLimit: number;
}

/** P14.02 AC-2 — `label:offsetMs` pairs, comma-separated (mirrors `parseScopeList`). */
export function parsePerformanceWindows(value: string): PerformanceCollectionWindow[] {
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .map((entry) => {
      const [bucket, offset] = entry.split(':');
      if (!bucket || !offset || !Number.isFinite(Number(offset))) {
        throw new Error(`PERFORMANCE_COLLECTION_WINDOWS: malformed window entry "${entry}" (expected "label:offsetMs")`);
      }
      return { bucket, offsetMs: Number(offset) };
    });
}

export function buildSocialConfig(config: WorkerConfig): SocialConfig {
  return {
    dispatcherIntervalMs: config.SOCIAL_DISPATCHER_INTERVAL_MS,
    dispatcherClaimLimit: config.SOCIAL_DISPATCHER_CLAIM_LIMIT,
    tokenRefreshWindowMs: config.SOCIAL_TOKEN_REFRESH_WINDOW_MS,
    refreshBatchLimit: config.SOCIAL_REFRESH_BATCH_LIMIT,
    instagramDailyPostLimit: config.SOCIAL_INSTAGRAM_DAILY_POST_LIMIT,
    tiktokUnauditedDailyUserLimit: config.SOCIAL_TIKTOK_UNAUDITED_DAILY_USER_LIMIT,
    tiktokAudited: config.SOCIAL_TIKTOK_AUDITED,
    tiktokAigcFieldResolved: config.SOCIAL_TIKTOK_AIGC_FIELD_RESOLVED,
    performanceCollectionWindows: parsePerformanceWindows(config.PERFORMANCE_COLLECTION_WINDOWS),
    performanceCollectionRetryBudgetMs: config.PERFORMANCE_COLLECTION_RETRY_BUDGET_MS,
    performanceCollectorBatchLimit: config.PERFORMANCE_COLLECTOR_BATCH_LIMIT,
  };
}
