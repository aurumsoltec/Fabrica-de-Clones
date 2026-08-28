import type { WorkerConfig } from '@vyra/config';

/**
 * Typed social-publishing configuration, derived once from `WorkerConfig`
 * (FF-13), mirroring `apps/worker-media/src/media/config.ts`'s convention.
 */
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
  };
}
