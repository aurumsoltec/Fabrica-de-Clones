'use client';

import { useRef, useState, type KeyboardEvent } from 'react';
import { translate } from '../i18n/strings';
import { CalendarChip, type CalendarItem } from './calendar-chip';
import { dateKeyInZone } from './timezone';
import { DragIntentProvider, Draggable, DropTarget } from '../interaction/drag';
import type { DragTarget } from '../interaction/drag-intent';

/**
 * Calendar view primitives — §27.1-§27.4 (P19.09).
 *
 * Three views, one item chip, one selection model. Drag reuses the P19.08
 * intent primitives directly rather than a calendar-specific mechanism — a
 * reschedule is the same "intent, not mutation" contract a pipeline card
 * drag is (FF-06).
 */

export const CALENDAR_VIEWS = ['month', 'week', 'agenda'] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];

export interface CalendarSelection {
  readonly view: CalendarView;
  /** ISO date (YYYY-MM-DD) — the reference date for whichever view is active. */
  readonly date: string;
}

export function prefersCoarsePointerBelowMd(mdBreakpointPx = 768): boolean {
  if (typeof globalThis.matchMedia !== 'function') return false;
  return (
    globalThis.matchMedia('(pointer: coarse)').matches &&
    globalThis.matchMedia(`(max-width: ${mdBreakpointPx - 1}px)`).matches
  );
}

/** §27.3 — every calendar view declares its timezone in the header. */
export function CalendarTimezoneHeader({ timeZone }: { timeZone: string }) {
  return <p className="vyra-calendar-timezone vyra-type-mono-sm">{translate('calendar.timezoneLabel', undefined, { zone: timeZone })}</p>;
}

// ── Month grid — §27.2 ───────────────────────────────────────────────────────

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function toIsoDate(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** 42 ISO dates (6 weeks x 7 days), Sunday-first, covering `referenceDate`'s month. */
export function buildMonthGrid(referenceDate: string): string[] {
  const [y, m] = referenceDate.split('-').map(Number) as [number, number];
  const firstOfMonth = new Date(Date.UTC(y, m - 1, 1));
  const startOffset = firstOfMonth.getUTCDay();
  const gridStart = new Date(Date.UTC(y, m - 1, 1 - startOffset));
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(gridStart);
    d.setUTCDate(gridStart.getUTCDate() + i);
    return toIsoDate(d);
  });
}

export interface MonthGridProps {
  /** Any ISO date (YYYY-MM-DD) within the month to render. */
  referenceDate: string;
  timeZone: string;
  viewerTimeZone?: string;
  items: readonly CalendarItem[];
  /** Injectable for tests; defaults to the real current date. */
  today?: string;
  onCreateAt?: (date: string) => void;
  onOpenItem?: (item: CalendarItem) => void;
  maxItemsPerCell?: number;
  /** Present only when drag-to-reschedule is offered (absent on coarse pointers below `md`, §27.4). */
  dragTargets?: readonly (DragTarget & { date: string })[];
  onMoveIntent?: (itemId: string, fromDate: string, toDate: string) => Promise<boolean>;
}

export function MonthGrid({
  referenceDate, timeZone, viewerTimeZone, items, today = toIsoDate(new Date()),
  onCreateAt, onOpenItem, maxItemsPerCell = 3, dragTargets, onMoveIntent,
}: MonthGridProps) {
  const month = referenceDate.slice(0, 7);
  const days = buildMonthGrid(referenceDate);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const gridRef = useRef<HTMLDivElement>(null);

  const itemsByDate = new Map<string, CalendarItem[]>();
  for (const item of items) {
    const key = dateKeyInZone(item.time);
    const list = itemsByDate.get(key) ?? [];
    list.push(item);
    itemsByDate.set(key, list);
  }

  const focusCell = (index: number) => {
    const clamped = Math.max(0, Math.min(days.length - 1, index));
    setFocusedIndex(clamped);
    gridRef.current?.querySelectorAll<HTMLElement>('[data-cell-index]')[clamped]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Grid navigation belongs to the cell itself, never to a nested
    // interactive element (a chip) bubbling its own Enter/keydown through —
    // a focused chip's native Enter-activates-button behaviour must reach it
    // undisturbed, per AC-5 "Enter on a chip opens the item". The handler is
    // bound once on the grid container, so `currentTarget` is always that
    // container; what matters is whether the event *originated* on a cell.
    if (!(event.target as HTMLElement).hasAttribute('data-cell-index')) return;
    const map: Record<string, number | undefined> = {
      ArrowRight: focusedIndex + 1,
      ArrowLeft: focusedIndex - 1,
      ArrowDown: focusedIndex + 7,
      ArrowUp: focusedIndex - 7,
      Home: focusedIndex - (focusedIndex % 7),
      End: focusedIndex - (focusedIndex % 7) + 6,
    };
    const next = map[event.key];
    if (next !== undefined) {
      event.preventDefault();
      focusCell(next);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      onCreateAt?.(days[focusedIndex]!);
    }
  };

  const grid = (
    <div
      ref={gridRef} role="grid" aria-label={translate('calendar.gridLabel')}
      onKeyDown={onKeyDown} className="vyra-calendar-month"
    >
      {Array.from({ length: 6 }, (_, week) => (
        <div key={week} role="row">
          {days.slice(week * 7, week * 7 + 7).map((date, col) => {
            const index = week * 7 + col;
            const dayItems = itemsByDate.get(date) ?? [];
            const isToday = date === today;
            const isPast = date < today;
            const isOutOfMonth = date.slice(0, 7) !== month;
            const target = dragTargets?.find((t) => t.date === date);

            const cell = (
              <div
                key={date}
                role="gridcell"
                data-cell-index={index}
                data-today={isToday || undefined}
                data-past={isPast || undefined}
                data-out-of-month={isOutOfMonth || undefined}
                tabIndex={index === focusedIndex ? 0 : -1}
                onFocus={() => setFocusedIndex(index)}
                aria-label={date}
              >
                <span className="vyra-type-mono-sm">{date.slice(-2)}</span>
                {dayItems.slice(0, maxItemsPerCell).map((item) =>
                  target ? (
                    <Draggable key={item.id} id={item.id} currentTargetId={date} draggable={target.valid}>
                      <CalendarChip item={item} viewerTimeZone={viewerTimeZone} onOpen={onOpenItem} />
                    </Draggable>
                  ) : (
                    <CalendarChip key={item.id} item={item} viewerTimeZone={viewerTimeZone} onOpen={onOpenItem} />
                  ),
                )}
                {dayItems.length > maxItemsPerCell && (
                  <span className="vyra-type-label-sm">
                    {translate('calendar.moreItems', undefined, { count: dayItems.length - maxItemsPerCell })}
                  </span>
                )}
              </div>
            );

            return target ? (
              <DropTarget key={date} target={target}>{cell}</DropTarget>
            ) : cell;
          })}
        </div>
      ))}
    </div>
  );

  return (
    <div className="vyra-calendar" data-view="month">
      <CalendarTimezoneHeader timeZone={timeZone} />
      {dragTargets && onMoveIntent ? (
        <DragIntentProvider targets={dragTargets} onMoveIntent={onMoveIntent}>{grid}</DragIntentProvider>
      ) : grid}
    </div>
  );
}

// ── Week columns ─────────────────────────────────────────────────────────────

export interface WeekColumnsProps {
  /** Any ISO date within the week to render. */
  referenceDate: string;
  timeZone: string;
  viewerTimeZone?: string;
  items: readonly CalendarItem[];
  onOpenItem?: (item: CalendarItem) => void;
  onCreateAt?: (date: string) => void;
}

export function buildWeekDays(referenceDate: string): string[] {
  const [y, m, d] = referenceDate.split('-').map(Number) as [number, number, number];
  const anchor = new Date(Date.UTC(y, m - 1, d));
  const start = new Date(anchor);
  start.setUTCDate(anchor.getUTCDate() - anchor.getUTCDay());
  return Array.from({ length: 7 }, (_, i) => {
    const day = new Date(start);
    day.setUTCDate(start.getUTCDate() + i);
    return toIsoDate(day);
  });
}

export function WeekColumns({ referenceDate, timeZone, viewerTimeZone, items, onOpenItem, onCreateAt }: WeekColumnsProps) {
  const days = buildWeekDays(referenceDate);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const rowRef = useRef<HTMLDivElement>(null);

  const itemsByDate = new Map<string, CalendarItem[]>();
  for (const item of items) {
    const key = dateKeyInZone(item.time);
    const list = itemsByDate.get(key) ?? [];
    list.push(item);
    itemsByDate.set(key, list);
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!(event.target as HTMLElement).hasAttribute('data-col-index')) return;
    const map: Record<string, number | undefined> = { ArrowRight: focusedIndex + 1, ArrowLeft: focusedIndex - 1 };
    const next = map[event.key];
    if (next !== undefined && next >= 0 && next < days.length) {
      event.preventDefault();
      setFocusedIndex(next);
      rowRef.current?.querySelectorAll<HTMLElement>('[data-col-index]')[next]?.focus();
      return;
    }
    if (event.key === 'Enter') { event.preventDefault(); onCreateAt?.(days[focusedIndex]!); }
  };

  return (
    <div className="vyra-calendar" data-view="week">
      <CalendarTimezoneHeader timeZone={timeZone} />
      <div ref={rowRef} role="grid" aria-label={translate('calendar.gridLabel')} onKeyDown={onKeyDown} className="vyra-calendar-week">
        <div role="row">
          {days.map((date, index) => (
            <div key={date} role="gridcell" data-col-index={index} tabIndex={index === focusedIndex ? 0 : -1}
              onFocus={() => setFocusedIndex(index)} aria-label={date}>
              <span className="vyra-type-mono-sm">{date}</span>
              {(itemsByDate.get(date) ?? []).map((item) => (
                <CalendarChip key={item.id} item={item} viewerTimeZone={viewerTimeZone} onOpen={onOpenItem} />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Agenda list ──────────────────────────────────────────────────────────────

export interface AgendaListProps {
  timeZone: string;
  viewerTimeZone?: string;
  items: readonly CalendarItem[];
  onOpenItem?: (item: CalendarItem) => void;
}

/** Agenda is a flat, chronological list — no grid geometry, so a plain list suffices for keyboard/roles. */
export function AgendaList({ timeZone, viewerTimeZone, items, onOpenItem }: AgendaListProps) {
  const sorted = [...items].sort((a, b) => a.time.instant.localeCompare(b.time.instant));
  return (
    <div className="vyra-calendar" data-view="agenda">
      <CalendarTimezoneHeader timeZone={timeZone} />
      {sorted.length === 0 ? (
        <p className="vyra-type-body-sm">{translate('calendar.emptyDay')}</p>
      ) : (
        <ul className="vyra-calendar-agenda">
          {sorted.map((item) => (
            <li key={item.id}>
              <CalendarChip item={item} viewerTimeZone={viewerTimeZone} onOpen={onOpenItem} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export { CalendarChip, type CalendarItem } from './calendar-chip';
export type { ZonedTime } from './timezone';
export { formatInZone, dualZoneLabel, dateKeyInZone } from './timezone';
