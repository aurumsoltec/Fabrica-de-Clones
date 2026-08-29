/**
 * P22.07 — `GATE-TT01`/`GATE-TT02` (`social-publishing.md`, `risks.md`) are
 * platform-wide facts about VYRA's own TikTok integration status, not
 * per-tenant/per-connection data: both gates are recorded `Open` (no app
 * audit yet, disclosure mechanism unconfirmed) for every TikTok channel,
 * so evaluating them is a static `platform === 'tiktok'` check, never a
 * lookup this UI would have to guess at (FF-15).
 */

export function isSelfOnlyRestricted(platform: string): boolean {
  return platform === 'tiktok'; // GATE-TT01 — unaudited, so every TikTok post is SELF_ONLY.
}

export function isAigcDisclosureBlocked(platform: string): boolean {
  return platform === 'tiktok'; // GATE-TT02 — disclosure mechanism unconfirmed; block rather than guess.
}
