import 'server-only';
import { apiCall } from './api';
import { READY } from './content-item-states';

/**
 * P21.07 — composes `GET /calendar`, `GET /social-connections` and
 * `GET /content-items?state=READY` into what the calendar screen needs.
 * `CalendarEntry` (`api-contracts.md` §3.3) carries no title/objective field
 * — neither does `ContentItem` (`GET /content-items`'s own projection) — so
 * `deriveTitle` below composes a channel-based label rather than fabricate
 * one; a real per-item title would need a new field this epic cannot add
 * (NG1).
 */

export interface CalendarEntryRow {
  id: string;
  contentItemId: string;
  channelId: string;
  platform: string;
  campaignId: string | null;
  scheduledFor: string;
  status: string;
  mode: string;
  externalPostId: string | null;
}

export interface ChannelRow {
  id: string;
  platform: string;
}

export interface ReadyItemRow {
  id: string;
  updatedAt: string;
}

export async function fetchCalendarEntries(cookieHeader: string, from: string, to: string): Promise<CalendarEntryRow[]> {
  const result = await apiCall<{ data: CalendarEntryRow[] }>(
    'GET',
    `/calendar?${new URLSearchParams({ from, to }).toString()}`,
    { cookieHeader },
  );
  return result.body.data;
}

export async function fetchConnectedChannels(cookieHeader: string): Promise<ChannelRow[]> {
  const result = await apiCall<{ data: (ChannelRow & { status: string })[] }>('GET', '/social-connections', { cookieHeader });
  return result.body.data.filter((c) => c.status !== 'revoked');
}

/** `READY` is, by the state machine's own design, exactly "not yet scheduled" — scheduling (T17) moves an item to `SCHEDULED`. */
export async function fetchUnscheduledReadyItems(cookieHeader: string): Promise<ReadyItemRow[]> {
  const result = await apiCall<{ data: ReadyItemRow[] }>('GET', `/content-items?state=${READY}&limit=100`, { cookieHeader });
  return result.body.data;
}
