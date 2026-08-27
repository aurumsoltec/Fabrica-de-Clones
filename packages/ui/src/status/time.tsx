/**
 * Time vocabulary — §21.5 (P18.13 AC-6).
 *
 * Relative under 7 days, absolute beyond, always with `<time datetime>` and the
 * absolute value in `title`, and always with a timezone when it differs from
 * the viewer's. A bare relative timestamp is unusable in a support
 * conversation, which is why the absolute value is always carried too.
 */
export const RELATIVE_WINDOW_DAYS = 7;

export interface TimestampProps {
  /** ISO 8601 with offset. */
  value: string;
  /** Tenant timezone, e.g. `America/Sao_Paulo`. */
  timeZone?: string;
  /** Viewer timezone; when it differs, the zone is shown. */
  viewerTimeZone?: string;
  now?: Date;
  locale?: string;
}

export function formatAbsolute(value: string, locale = 'pt-BR', timeZone?: string): string {
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
    ...(timeZone ? { timeZone } : {}),
  }).format(new Date(value));
}

export function isRelative(value: string, now = new Date()): boolean {
  const deltaMs = Math.abs(now.getTime() - new Date(value).getTime());
  return deltaMs < RELATIVE_WINDOW_DAYS * 24 * 60 * 60 * 1000;
}

export function formatRelative(value: string, locale = 'pt-BR', now = new Date()): string {
  const deltaMs = new Date(value).getTime() - now.getTime();
  const abs = Math.abs(deltaMs);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' });

  const minute = 60_000, hour = 60 * minute, day = 24 * hour;
  if (abs < minute) return rtf.format(Math.round(deltaMs / 1000), 'second');
  if (abs < hour) return rtf.format(Math.round(deltaMs / minute), 'minute');
  if (abs < day) return rtf.format(Math.round(deltaMs / hour), 'hour');
  return rtf.format(Math.round(deltaMs / day), 'day');
}

export function Timestamp({
  value, timeZone, viewerTimeZone, now = new Date(), locale = 'pt-BR',
}: TimestampProps) {
  const absolute = formatAbsolute(value, locale, timeZone);
  const relative = isRelative(value, now);
  const showZone = timeZone !== undefined && viewerTimeZone !== undefined && timeZone !== viewerTimeZone;
  const shown = relative ? formatRelative(value, locale, now) : absolute;

  return (
    <time
      dateTime={value}
      title={showZone ? `${absolute} (${timeZone})` : absolute}
      className="vyra-timestamp"
      data-relative={relative}
      data-zone={showZone ? timeZone : undefined}
    >
      {shown}
      {showZone && <span className="vyra-timestamp-zone vyra-type-mono-sm"> {timeZone}</span>}
    </time>
  );
}
