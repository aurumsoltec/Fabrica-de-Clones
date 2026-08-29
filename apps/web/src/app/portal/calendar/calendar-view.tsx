'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Banner, EmptyState, translate } from '@vyra/ui';
import {
  MonthGrid, WeekColumns, AgendaList,
  CALENDAR_VIEWS, type CalendarView, type CalendarItem,
} from '@vyra/ui/calendar';
import type { DragTarget } from '@vyra/ui/drag';
import { rescheduleItemAction } from '../../actions/calendar-actions';
import type { CalendarEntryRow, ChannelRow, ReadyItemRow } from '../../../lib/calendar-data';
import { DEFAULT_TENANT_TIMEZONE, CHANNEL_MIN_INTERVAL_MINUTES, isChannelRestricted, toZonedTime } from '../../../lib/calendar-config';
import { PLATFORM_LABEL_KEY } from '../../../lib/social-platforms';
import { UnscheduledRail } from './unscheduled-rail';
import { ScheduleDrawer, type ScheduleTarget } from './schedule-drawer';

/**
 * §27.1/§31.9 `portal-calendar`. AC-1: view + reference date live in the
 * URL. AC-2: timezone always explicit (`DEFAULT_TENANT_TIMEZONE` — the
 * real per-tenant value has no server field yet, `lib/calendar-config.ts`).
 * AC-3: drag-to-reschedule is real (`MonthGrid`'s own `dragTargets`/
 * `onMoveIntent`, P19.08/09). Drag-to-schedule *from the external
 * unscheduled rail* is not: `MonthGrid` owns its own `DragIntentProvider`
 * internally and does not expose it for a sibling panel to join, so
 * scheduling a `READY` item uses the rail's own `Schedule` action instead —
 * the same click-opens-a-drawer interaction §27.4 already names for an
 * empty cell, with full keyboard reachability either way.
 */
function platformLabel(platform: string): string {
  const key = PLATFORM_LABEL_KEY[platform as keyof typeof PLATFORM_LABEL_KEY];
  return key ? translate(key) : platform;
}

export function CalendarView({
  entries,
  channels,
  unscheduled,
}: {
  entries: readonly CalendarEntryRow[];
  channels: readonly ChannelRow[];
  unscheduled: readonly ReadyItemRow[];
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [viewerTimeZone, setViewerTimeZone] = useState<string | undefined>(undefined);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [scheduleTarget, setScheduleTarget] = useState<ScheduleTarget | null>(null);
  const [regionError, setRegionError] = useState<string | null>(null);

  useEffect(() => {
    setViewerTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  }, []);

  const view = (CALENDAR_VIEWS as readonly string[]).includes(searchParams.get('view') ?? '')
    ? (searchParams.get('view') as CalendarView)
    : 'month';
  const referenceDate = searchParams.get('date') ?? new Date().toISOString().slice(0, 10);

  const setView = (next: CalendarView) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('view', next);
    router.push(`/portal/calendar?${params.toString()}`);
  };

  const items: CalendarItem[] = useMemo(
    () =>
      entries.map((entry) => {
        const restricted = isChannelRestricted(entry.platform);
        return {
          id: entry.id,
          title: restricted
            ? `${platformLabel(entry.platform)} · ${translate('calendar.restrictedTitleSuffix')}`
            : platformLabel(entry.platform),
          time: toZonedTime(entry.scheduledFor),
          channel: entry.platform as CalendarItem['channel'],
          statusVocabulary: 'publication',
          statusState: entry.status,
        };
      }),
    [entries],
  );

  // AC-5 — conflict detection: two publications to the same channel inside
  // the configured minimum interval. Warns (a banner naming both), never
  // blocks — only the platform itself may refuse a schedule.
  const conflicts = useMemo(() => {
    const found: Array<{ a: CalendarEntryRow; b: CalendarEntryRow }> = [];
    for (let i = 0; i < entries.length; i += 1) {
      for (let j = i + 1; j < entries.length; j += 1) {
        const a = entries[i]!;
        const b = entries[j]!;
        if (a.platform !== b.platform) continue;
        const deltaMinutes = Math.abs(new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime()) / 60_000;
        if (deltaMinutes < (CHANNEL_MIN_INTERVAL_MINUTES[a.platform] ?? 60)) found.push({ a, b });
      }
    }
    return found;
  }, [entries]);

  const today = new Date().toISOString().slice(0, 10);
  const dragTargets: (DragTarget & { date: string })[] = useMemo(() => {
    const days = new Set<string>();
    // Only dates already carrying at least one entry, plus every future
    // date in the visible month, need a target descriptor — MonthGrid reads
    // this per-cell.
    for (let d = 0; d < 42; d += 1) {
      const date = new Date(referenceDate.slice(0, 8) + '01');
      date.setUTCDate(date.getUTCDate() - date.getUTCDay() + d);
      days.add(date.toISOString().slice(0, 10));
    }
    return Array.from(days).map((date) => ({
      id: date,
      date,
      label: date,
      valid: date >= today,
      invalidReason: date < today ? translate('calendar.pastDateInvalid') : undefined,
    }));
  }, [referenceDate, today]);

  const onMoveIntent = async (itemId: string, _from: string, toDate: string): Promise<boolean> => {
    const entry = entries.find((e) => e.id === itemId);
    if (!entry) return false;
    const time = entry.scheduledFor.slice(11, 16);
    const scheduledFor = new Date(`${toDate}T${time}:00`).toISOString();
    const result = await rescheduleItemAction(entry.id, entry.contentItemId, entry.channelId, scheduledFor);
    if (!result.ok) setRegionError(result.errorCode ?? 'internal_error');
    return result.ok;
  };

  const isDesktop = typeof window !== 'undefined' ? window.innerWidth >= 768 : true;

  return (
    <div className="vyra-calendar-screen">
      <div className="vyra-calendar-view-switch" role="group" aria-label={translate('calendar.viewSwitchLabel')}>
        {CALENDAR_VIEWS.map((v) => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>
            {translate(v === 'month' ? 'calendar.month' : v === 'week' ? 'calendar.week' : 'calendar.agenda')}
          </button>
        ))}
      </div>

      {regionError && <Banner scope="region" tone="error" message={translate('calendar.rescheduleFailed')} onDismiss={() => setRegionError(null)} />}
      {conflicts.length > 0 && (
        <Banner
          scope="region"
          tone="warning"
          message={translate('calendar.conflictWarning', undefined, { count: conflicts.length })}
        />
      )}

      {/* §19.1 `filtered` — data may well exist outside this period; the grid keeps its frame either way. */}
      {items.length === 0 && (
        <EmptyState kind="filtered" title={translate('calendar.emptyPeriodTitle')} body={translate('calendar.emptyPeriodBody')} onClearFilters={() => router.push('/portal/calendar')} />
      )}

      <div className="vyra-calendar-layout">
        {view === 'month' && (
          <MonthGrid
            referenceDate={referenceDate}
            timeZone={DEFAULT_TENANT_TIMEZONE}
            viewerTimeZone={viewerTimeZone}
            items={items}
            onCreateAt={(date) => setScheduleTarget({ itemId: '', prefillDate: date })}
            onOpenItem={(item) => {
              const entry = entries.find((e) => e.id === item.id);
              if (entry) setScheduleTarget({ itemId: entry.contentItemId, scheduledPublicationId: entry.id, prefillDate: entry.scheduledFor.slice(0, 10) });
            }}
            dragTargets={isDesktop ? dragTargets : undefined}
            onMoveIntent={isDesktop ? onMoveIntent : undefined}
          />
        )}
        {view === 'week' && (
          <WeekColumns
            referenceDate={referenceDate}
            timeZone={DEFAULT_TENANT_TIMEZONE}
            viewerTimeZone={viewerTimeZone}
            items={items}
            onOpenItem={(item) => {
              const entry = entries.find((e) => e.id === item.id);
              if (entry) setScheduleTarget({ itemId: entry.contentItemId, scheduledPublicationId: entry.id, prefillDate: entry.scheduledFor.slice(0, 10) });
            }}
          />
        )}
        {view === 'agenda' && (
          <AgendaList
            timeZone={DEFAULT_TENANT_TIMEZONE}
            viewerTimeZone={viewerTimeZone}
            items={items}
            onOpenItem={(item) => {
              const entry = entries.find((e) => e.id === item.id);
              if (entry) setScheduleTarget({ itemId: entry.contentItemId, scheduledPublicationId: entry.id, prefillDate: entry.scheduledFor.slice(0, 10) });
            }}
          />
        )}

        <UnscheduledRail
          items={unscheduled}
          collapsed={railCollapsed}
          onToggleCollapsed={() => setRailCollapsed((c) => !c)}
          onSchedule={(itemId) => setScheduleTarget({ itemId })}
        />
      </div>

      <ScheduleDrawer
        target={scheduleTarget}
        channels={channels}
        unscheduled={unscheduled}
        onClose={() => setScheduleTarget(null)}
        onScheduled={() => router.refresh()}
      />
    </div>
  );
}
