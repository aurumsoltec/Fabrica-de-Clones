/**
 * The timezone contract — §27.3 (P19.09 AC-3).
 *
 * "A publication time is never displayed without a timezone anywhere in the
 * product." `ZonedTime` is how that becomes a type error rather than a
 * review comment: every calendar prop that carries a time takes this shape,
 * never a bare ISO string, so a caller cannot omit the zone and still
 * compile.
 */
export interface ZonedTime {
  /** ISO 8601 instant. */
  readonly instant: string;
  /** IANA zone, e.g. `America/Sao_Paulo` — the tenant's authoritative zone (`ADR-0010`). */
  readonly timeZone: string;
}

export function formatInZone(time: ZonedTime, locale = 'pt-BR'): string {
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit', minute: '2-digit', timeZone: time.timeZone,
  }).format(new Date(time.instant));
}

export function dateKeyInZone(time: ZonedTime): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: time.timeZone,
  }).formatToParts(new Date(time.instant));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/**
 * §27.3 — "if the viewer's timezone differs, both are shown". Returns null
 * when they match (or no viewer zone is known), so a caller renders nothing
 * extra rather than a redundant "same zone" line.
 */
export function dualZoneLabel(time: ZonedTime, viewerTimeZone: string | undefined, locale = 'pt-BR'): string | null {
  if (!viewerTimeZone || viewerTimeZone === time.timeZone) return null;
  const tenant = formatInZone(time, locale);
  const viewer = new Intl.DateTimeFormat(locale, {
    hour: '2-digit', minute: '2-digit', timeZone: viewerTimeZone,
  }).format(new Date(time.instant));
  return `${tenant} (${time.timeZone}) · ${viewer} (${viewerTimeZone})`;
}
