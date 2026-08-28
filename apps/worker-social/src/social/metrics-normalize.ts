import type { RawMetrics } from '@vyra/contracts';
import type { NormalizedMetrics, SocialPlatform } from '@vyra/database';

/**
 * Per-platform metric normalization (P14.04). `performance.md` §1: "platforms
 * do not return the same metrics" — each mapper reads only the platform-
 * native keys that platform's `fetchMetrics` actually returns and leaves
 * every other normalized column `null` (I-PF1). AC-5: no mapper invents a
 * field the platform did not return, and no cross-platform sum is computed
 * here (ASM-PF01) — that stays entirely out of this module.
 */

function num(values: Record<string, number>, key: string): number | null {
  return typeof values[key] === 'number' ? values[key] : null;
}

const EMPTY: NormalizedMetrics = {
  views: null,
  reach: null,
  likes: null,
  comments: null,
  shares: null,
  saves: null,
  watchTime: null,
  avgWatchTime: null,
  engagement: null,
};

/** Meta Graph API insight field names (Instagram/Facebook) — `social-publishing.md` §2. */
function normalizeMeta(values: Record<string, number>): NormalizedMetrics {
  return {
    ...EMPTY,
    views: num(values, 'impressions'),
    reach: num(values, 'reach'),
    likes: num(values, 'like_count'),
    comments: num(values, 'comment_count'),
    shares: num(values, 'share_count'),
    saves: num(values, 'saved_count'),
  };
}

/** TikTok Display/Research API field names — `social-publishing.md` §3. */
function normalizeTikTok(values: Record<string, number>): NormalizedMetrics {
  return {
    ...EMPTY,
    views: num(values, 'play_count'),
    likes: num(values, 'digg_count'),
    comments: num(values, 'comment_count'),
    shares: num(values, 'share_count'),
    watchTime: num(values, 'total_time_watched'),
    avgWatchTime: num(values, 'average_time_watched'),
  };
}

export function normalizeMetrics(platform: SocialPlatform, raw: RawMetrics): NormalizedMetrics {
  return platform === 'tiktok' ? normalizeTikTok(raw.values) : normalizeMeta(raw.values);
}
