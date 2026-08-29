'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Banner, Button, Checkbox, Overlay, Select, TextInput, translate,
  type ChannelName,
} from '@vyra/ui';
import { MonthGrid, AgendaList, type CalendarItem } from '@vyra/ui/calendar';
import type { DragTarget } from '@vyra/ui/drag';
import type { SocialConnectionView } from '@vyra/contracts';
import { useStudioDegraded } from '../../../../lib/studio-degraded-context';
import { isSelfOnlyRestricted } from '../../../../lib/publishing-gates';
import {
  listStudioSocialConnectionsAction,
  rescheduleStudioPublicationAction,
  scheduleStudioContentItemAction,
} from '../../../actions/studio-actions';

/**
 * P22.08 AC-1/AC-4/AC-5 — the cross-client calendar's interactive shell,
 * built over the P19.09/P19.08 primitives (`MonthGrid`, drag-as-intent).
 * Split from `page.tsx` (a server component) because dragging, selection
 * and the bulk-scheduling modal all need client state.
 *
 * P22.11 AC-5 reconciliation: AC-1 names "week only at md", but P22.11's
 * later, cross-cutting degraded-mode matrix supersedes that at exactly `md`
 * — boards/grids render as a flat list there, single-object actions only.
 * Dragging and bulk selection are both multi-object interactions, so both
 * are disabled under `useStudioDegraded()`; the `AgendaList` primitive
 * already exists for exactly this "no grid geometry" case, so `md` renders
 * that instead of the week grid; `lg+` renders `MonthGrid`, fully
 * interactive. This is a disclosed narrowing, not a silent one.
 */

export interface CalendarBoardEntry {
  id: string;
  contentItemId: string;
  channelId: string;
  platform: string;
  campaignId: string | null;
  scheduledFor: string;
  status: string;
  mode: string;
  externalPostId: string | null;
  tenantId: string;
}

export interface UnscheduledItem {
  id: string;
  tenantId: string;
  campaignId: string | null;
  stateEnteredAt: string;
}

/** ASM-P21-03 — channel minimum-interval config; no per-channel override exists yet, so every platform shares this documented default. */
const CONFLICT_WINDOW_MS = 60 * 60 * 1000;

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function computeConflicts(entries: readonly CalendarBoardEntry[]): ReadonlySet<string> {
  const conflicted = new Set<string>();
  const scheduled = entries.filter((e) => e.status === 'scheduled');
  for (let i = 0; i < scheduled.length; i += 1) {
    for (let j = i + 1; j < scheduled.length; j += 1) {
      const a = scheduled[i]!;
      const b = scheduled[j]!;
      // AC-3 — same client, same channel/platform, within the configured
      // interval is a warning; different clients to the same channel is
      // never a conflict, even at the same instant (EX-P22-21).
      if (a.tenantId !== b.tenantId || a.platform !== b.platform) continue;
      const delta = Math.abs(new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime());
      if (delta < CONFLICT_WINDOW_MS) {
        conflicted.add(a.id);
        conflicted.add(b.id);
      }
    }
  }
  return conflicted;
}

function withNewDate(instant: string, newDate: string): string {
  const original = new Date(instant);
  const [y, m, d] = newDate.split('-').map(Number) as [number, number, number];
  const moved = new Date(original);
  moved.setUTCFullYear(y, m - 1, d);
  return moved.toISOString();
}

export function CalendarBoard({
  entries: initialEntries,
  unscheduledItems,
  tenantId,
  tenantLabels,
  referenceDate,
}: {
  entries: readonly CalendarBoardEntry[];
  unscheduledItems: readonly UnscheduledItem[];
  tenantId: string | undefined;
  tenantLabels: Record<string, string>;
  referenceDate: string;
}) {
  const tenantLabel = (id: string) => tenantLabels[id] ?? id;
  const router = useRouter();
  const degraded = useStudioDegraded();
  const [entries, setEntries] = useState(initialEntries);
  const [rejected, setRejected] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);

  const today = toIsoDate(new Date());
  const conflicts = useMemo(() => computeConflicts(entries), [entries]);

  const items: CalendarItem[] = useMemo(
    () =>
      entries.map((e) => {
        let base = tenantId ? platformLabel(e.platform) : `${tenantLabel(e.tenantId)} — ${platformLabel(e.platform)}`;
        if (isSelfOnlyRestricted(e.platform)) base = `${base} (${translate('publishingBoard.gateTt01Restriction')})`;
        if (conflicts.has(e.id)) base = `${translate('studioCalendar.conflictPrefix')} ${base}`;
        return {
          id: e.id,
          title: base,
          time: { instant: e.scheduledFor, timeZone: 'UTC' },
          channel: e.platform as ChannelName,
          statusVocabulary: 'publication' as const,
          statusState: e.status,
        };
      }),
    [entries, tenantId, tenantLabel, conflicts],
  );

  // AC-4 — every day from today onward is a legal drop target; the server
  // (`PgPublicationRepository.reschedule`'s own `WHERE status = 'scheduled'`
  // guard) is the real authority over which *item* may actually move, so an
  // attempt to drag a non-scheduled item onto a valid day is refused there
  // and reverts, exactly AC-4's "refused drop reverts with a region-level
  // error" — never a second, client-side copy of that rule.
  const dragTargets: readonly (DragTarget & { date: string })[] = useMemo(() => {
    const days = new Set(entries.map((e) => e.scheduledFor.slice(0, 10)));
    for (let i = 0; i < 60; i += 1) {
      const d = new Date();
      d.setUTCDate(d.getUTCDate() + i);
      days.add(toIsoDate(d));
    }
    return [...days].map((date) => ({
      id: date,
      date,
      label: date,
      valid: date >= today,
      invalidReason: date < today ? translate('studioCalendar.pastDayInvalid') : undefined,
    }));
  }, [entries, today]);

  async function onMoveIntent(itemId: string, _fromDate: string, toDate: string): Promise<boolean> {
    const entry = entries.find((e) => e.id === itemId);
    if (!entry) return false;
    const nextInstant = withNewDate(entry.scheduledFor, toDate);
    const result = await rescheduleStudioPublicationAction(entry.tenantId, entry.id, nextInstant);
    if (result.error) {
      setRejected(true);
      return false;
    }
    setEntries((prev) => prev.map((e) => (e.id === itemId ? { ...e, scheduledFor: nextInstant } : e)));
    router.refresh();
    return true;
  }

  const scopedUnscheduled = tenantId ? unscheduledItems.filter((i) => i.tenantId === tenantId) : unscheduledItems;
  const selectedItems = scopedUnscheduled.filter((i) => selected.has(i.id));

  return (
    <div className="vyra-calendar-board">
      {rejected && (
        <Banner scope="region" tone="error" message={translate('drag.rejected')} onDismiss={() => setRejected(false)} />
      )}

      {degraded ? (
        <AgendaList timeZone="UTC" items={items} />
      ) : (
        <MonthGrid
          referenceDate={referenceDate}
          timeZone="UTC"
          items={items}
          today={today}
          dragTargets={dragTargets}
          onMoveIntent={onMoveIntent}
        />
      )}

      <section aria-label={translate('studioCalendar.unscheduledTitle')} className="vyra-calendar-unscheduled">
        <h3 className="vyra-type-heading-sm">{translate('studioCalendar.unscheduledTitle')}</h3>
        {scopedUnscheduled.length === 0 ? (
          <p className="vyra-type-body-sm">{translate('studioCalendar.unscheduledEmpty')}</p>
        ) : (
          <>
            <ul className="vyra-calendar-unscheduled-list">
              {scopedUnscheduled.map((item) => (
                <li key={item.id} className="vyra-calendar-unscheduled-row">
                  {degraded ? (
                    <span className="vyra-type-body-sm">{`${tenantLabel(item.tenantId)} — ${item.id}`}</span>
                  ) : (
                    <Checkbox
                      label={`${tenantLabel(item.tenantId)} — ${item.id}`}
                      checked={selected.has(item.id)}
                      onChange={(event) => {
                        const next = new Set(selected);
                        if (event.target.checked) next.add(item.id);
                        else next.delete(item.id);
                        setSelected(next);
                      }}
                    />
                  )}
                </li>
              ))}
            </ul>
            {degraded ? (
              <p className="vyra-type-body-sm">{translate('studioCalendar.bulkDegradedReason')}</p>
            ) : (
              <Button
                variant="secondary"
                disabled={selectedItems.length === 0}
                onClick={() => setBulkOpen(true)}
              >
                {translate('studioCalendar.bulkScheduleAction', undefined, { count: selectedItems.length })}
              </Button>
            )}
          </>
        )}
      </section>

      {bulkOpen && (
        <BulkScheduleModal
          items={selectedItems}
          tenantLabel={tenantLabel}
          onClose={() => setBulkOpen(false)}
          onDone={() => {
            setBulkOpen(false);
            setSelected(new Set());
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function platformLabel(platform: string): string {
  return platform.charAt(0).toUpperCase() + platform.slice(1);
}

/** AC-5 — states count and clients before executing, then loops the existing single-item `POST /studio/content-items/{id}/schedule` (T17) once per item; no batch backend, per ADR-0037's additive-minimal rule. */
function BulkScheduleModal({
  items,
  tenantLabel,
  onClose,
  onDone,
}: {
  items: readonly UnscheduledItem[];
  tenantLabel: (id: string) => string;
  onClose: () => void;
  onDone: () => void;
}) {
  // `items` is a fixed snapshot handed in when the modal opens (the parent
  // never mutates it while open), so the distinct-tenant set is stable for
  // this modal's whole lifetime — the connection fetch below runs once.
  const distinctTenants = useMemo(() => [...new Set(items.map((i) => i.tenantId))], [items]);
  const [connections, setConnections] = useState<Record<string, SocialConnectionView[]>>({});
  const [channelByTenant, setChannelByTenant] = useState<Record<string, string>>({});
  const [scheduledFor, setScheduledFor] = useState('');
  const [mode, setMode] = useState<'auto' | 'manual'>('manual');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    for (const t of distinctTenants) {
      void listStudioSocialConnectionsAction(t).then((result) => {
        setConnections((prev) => ({ ...prev, [t]: result.data }));
      });
    }
  }, [distinctTenants]);

  const clientsLabel = distinctTenants.map(tenantLabel).join(', ');
  const readyToRun =
    scheduledFor.length > 0 && distinctTenants.every((t) => Boolean(channelByTenant[t]));

  async function run() {
    setRunning(true);
    setError(null);
    const isoScheduledFor = new Date(scheduledFor).toISOString();
    for (const item of items) {
      const channelId = channelByTenant[item.tenantId];
      if (!channelId) continue;
      const result = await scheduleStudioContentItemAction(item.tenantId, item.id, channelId, isoScheduledFor, mode);
      if (result.error) {
        setError(result.error);
        setRunning(false);
        return;
      }
    }
    setRunning(false);
    onDone();
  }

  return (
    <Overlay kind="dialog" open onClose={onClose} title={translate('studioCalendar.bulkScheduleTitle')} size="md">
      <Banner
        scope="region"
        tone="neutral"
        message={translate('studioCalendar.bulkConfirmMessage', undefined, { count: items.length, clients: clientsLabel })}
      />
      {error && <Banner scope="region" tone="error" message={error} />}

      {distinctTenants.map((t) => (
        <Select
          key={t}
          label={translate('studioCalendar.bulkChannelLabel', undefined, { client: tenantLabel(t) })}
          value={channelByTenant[t] ?? ''}
          onChange={(event) => setChannelByTenant((prev) => ({ ...prev, [t]: event.target.value }))}
          options={[
            { value: '', label: translate('studioCalendar.bulkChannelPlaceholder') },
            ...(connections[t] ?? []).map((c) => ({ value: c.id, label: `${c.platform} — ${c.externalAccountRef}` })),
          ]}
        />
      ))}

      <TextInput
        type="datetime-local"
        label={translate('studioCalendar.bulkDateLabel')}
        value={scheduledFor}
        onChange={(event) => setScheduledFor(event.target.value)}
      />

      <Select
        label={translate('studioCalendar.bulkModeLabel')}
        value={mode}
        onChange={(event) => setMode(event.target.value as 'auto' | 'manual')}
        options={[
          { value: 'manual', label: translate('studioCalendar.modeManual') },
          { value: 'auto', label: translate('studioCalendar.modeAuto') },
        ]}
      />

      <Button variant="primary" disabled={!readyToRun || running} onClick={() => void run()}>
        {running ? translate('studioCalendar.bulkRunning') : translate('studioCalendar.bulkConfirmAction')}
      </Button>
    </Overlay>
  );
}
