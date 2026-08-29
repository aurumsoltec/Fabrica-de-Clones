/**
 * P21.07 — configuration this contract has no server-side source for yet.
 * No `timeZone` column exists anywhere in `packages/database`/`packages/
 * contracts` (grepped before adding this) — §27.3's "tenant timezone is
 * authoritative" cannot be read from real data today, and NG1 forbids this
 * epic adding the field. `DEFAULT_TENANT_TIMEZONE` is a documented stand-in
 * so every calendar time is still genuinely zoned (never a bare timestamp,
 * AC-2's mechanical half) rather than a fabricated per-tenant value.
 *
 * `CHANNEL_MIN_INTERVAL_MINUTES`/`CHANNEL_BEST_TIME` are `OQ-PX-03`/
 * `ASM-P21-03`'s own words: "configuration per channel with a documented
 * default" — a product decision, not a mechanism this file invents.
 */
export const DEFAULT_TENANT_TIMEZONE = 'America/Sao_Paulo';

export const CHANNEL_MIN_INTERVAL_MINUTES: Readonly<Record<string, number>> = {
  instagram: 60,
  facebook: 60,
  tiktok: 90,
};

export const CHANNEL_BEST_TIME: Readonly<Record<string, string>> = {
  instagram: '09:00',
  facebook: '09:00',
  tiktok: '18:00',
};

/**
 * `GATE-TT01` (`risks.md`): TikTok publishing is restricted to `SELF_ONLY`
 * until the TikTok app audit passes. `calendarEntrySchema.status` has no
 * `restricted` value in the real contract (only `@vyra/ui`'s
 * `PUBLICATION_STATES` vocabulary does) and no field anywhere signals
 * per-item posting-mode restriction — this treats the gate as closed for
 * every TikTok item, which is the honest, conservative default until a real
 * signal exists.
 */
export function isChannelRestricted(platform: string): boolean {
  return platform === 'tiktok';
}

export function toZonedTime(instant: string, timeZone: string = DEFAULT_TENANT_TIMEZONE): { instant: string; timeZone: string } {
  return { instant, timeZone };
}
