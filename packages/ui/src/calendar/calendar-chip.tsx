import { ChannelMark, type ChannelName } from '../icons/semantic';
import { StatusChip, type Vocabulary } from '../status/status-chip';
import { translate } from '../i18n/strings';
import { dualZoneLabel, formatInZone, type ZonedTime } from './timezone';

/**
 * The one item-chip component shared by all three calendar views — §27.2
 * (P19.09 AC-1, AC-3).
 *
 * `time` is a `ZonedTime`, never a bare timestamp: AC-3 ("a time rendered by
 * any calendar primitive without a timezone is a type error") is this prop's
 * type, not a runtime check.
 */
export interface CalendarItem {
  readonly id: string;
  readonly title: string;
  readonly time: ZonedTime;
  readonly channel?: ChannelName;
  readonly statusVocabulary?: Vocabulary;
  readonly statusState?: string;
}

export interface CalendarChipProps {
  item: CalendarItem;
  viewerTimeZone?: string;
  onOpen?: (item: CalendarItem) => void;
}

export function CalendarChip({ item, viewerTimeZone, onOpen }: CalendarChipProps) {
  const dual = dualZoneLabel(item.time, viewerTimeZone);

  return (
    <button
      type="button"
      className="vyra-calendar-chip"
      onClick={() => onOpen?.(item)}
      title={dual ?? undefined}
    >
      {item.channel && <ChannelMark channel={item.channel} label={item.channel} size={16} />}
      <time className="vyra-type-mono-sm" dateTime={item.time.instant} title={dual ?? undefined}>
        {formatInZone(item.time)}
      </time>
      <span className="vyra-calendar-chip-title vyra-type-body-sm" data-truncation="wrap-2">
        {item.title}
      </span>
      {item.statusVocabulary && item.statusState && (
        <StatusChip vocabulary={item.statusVocabulary} state={item.statusState} />
      )}
    </button>
  );
}

export const CALENDAR_MORE_LABEL = (count: number): string => translate('calendar.moreItems', undefined, { count });
