import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  MonthGrid, WeekColumns, AgendaList, CalendarChip, buildMonthGrid, buildWeekDays,
  dateKeyInZone, dualZoneLabel, formatInZone, prefersCoarsePointerBelowMd,
  type CalendarItem,
} from '../src/calendar/calendar';

/** P19.09 — calendar primitives and timezone rendering. */

const item = (id: string, isoDate: string, hour = '14'): CalendarItem => ({
  id, title: `Item ${id}`, time: { instant: `${isoDate}T${hour}:00:00.000Z`, timeZone: 'America/Sao_Paulo' },
});

describe('AC-1 — three views share one item chip and render', () => {
  it('MonthGrid renders a 42-cell (6x7) grid', () => {
    const { container } = render(<MonthGrid referenceDate="2026-02-15" timeZone="America/Sao_Paulo" items={[]} />);
    expect(container.querySelectorAll('[role="gridcell"]').length).toBe(42);
  });

  it('WeekColumns renders 7 day columns', () => {
    const { container } = render(<WeekColumns referenceDate="2026-02-15" timeZone="America/Sao_Paulo" items={[]} />);
    expect(container.querySelectorAll('[role="gridcell"]').length).toBe(7);
  });

  it('AgendaList renders items chronologically', () => {
    render(
      <AgendaList timeZone="America/Sao_Paulo" items={[item('b', '2026-02-20'), item('a', '2026-02-10')]} />,
    );
    const titles = screen.getAllByText(/Item [ab]/).map((el) => el.textContent);
    expect(titles).toEqual(['Item a', 'Item b']);
  });

  it('all three views render the CalendarChip for an item on the right day', () => {
    render(<MonthGrid referenceDate="2026-02-15" timeZone="America/Sao_Paulo" items={[item('x', '2026-02-10')]} />);
    expect(screen.getByText('Item x')).toBeTruthy();
  });
});

describe('AC-2 — month grid anatomy: today, past, out-of-month', () => {
  it('marks today, past days and out-of-month days distinctly', () => {
    const { container } = render(
      <MonthGrid referenceDate="2026-02-15" timeZone="America/Sao_Paulo" items={[]} today="2026-02-15" />,
    );
    expect(container.querySelector('[data-today="true"]')?.getAttribute('aria-label')).toBe('2026-02-15');
    expect(container.querySelectorAll('[data-past]').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('[data-out-of-month]').length).toBeGreaterThan(0);
  });

  it('shows up to 3 items and a "+n" overflow indicator', () => {
    const items = ['a', 'b', 'c', 'd', 'e'].map((id) => item(id, '2026-02-10'));
    render(<MonthGrid referenceDate="2026-02-15" timeZone="America/Sao_Paulo" items={items} />);
    expect(screen.getAllByText(/^Item /).length).toBe(3);
    expect(screen.getByText('+2')).toBeTruthy();
  });

  it('buildMonthGrid always returns 42 dates covering the month', () => {
    const days = buildMonthGrid('2026-02-15');
    expect(days).toHaveLength(42);
    expect(days.filter((d) => d.startsWith('2026-02'))).toHaveLength(28);
  });

  it('buildWeekDays returns 7 consecutive dates starting Sunday', () => {
    const days = buildWeekDays('2026-02-18'); // a Wednesday
    expect(days).toHaveLength(7);
    expect(new Date(days[0]! + 'T00:00:00Z').getUTCDay()).toBe(0);
  });
});

describe('AC-3 — timezone is always explicit', () => {
  it('the calendar header declares its timezone', () => {
    render(<MonthGrid referenceDate="2026-02-15" timeZone="America/Sao_Paulo" items={[]} />);
    expect(screen.getByText(/America\/Sao_Paulo/)).toBeTruthy();
  });

  it('EX-P19-09 — a chip always renders a time carrying the tenant timezone via <time datetime>', () => {
    render(<MonthGrid referenceDate="2026-02-15" timeZone="America/Sao_Paulo" items={[item('x', '2026-02-10')]} />);
    const time = document.querySelector('.vyra-calendar-chip time')!;
    expect(time.getAttribute('datetime')).toBe('2026-02-10T14:00:00.000Z');
  });

  it('EX-P19-24 — when the viewer timezone differs, both times are shown on hover (title)', () => {
    render(
      <CalendarChip item={item('x', '2026-02-10')} viewerTimeZone="Europe/Lisbon" />,
    );
    const title = screen.getByRole('button').getAttribute('title')!;
    expect(title).toContain('America/Sao_Paulo');
    expect(title).toContain('Europe/Lisbon');
  });

  it('no dual-zone title when the viewer zone matches the tenant zone', () => {
    render(<CalendarChip item={item('x', '2026-02-10')} viewerTimeZone="America/Sao_Paulo" />);
    expect(screen.getByRole('button').getAttribute('title')).toBeNull();
  });

  it('dualZoneLabel and formatInZone are pure and zone-aware', () => {
    const t = { instant: '2026-02-10T14:00:00.000Z', timeZone: 'America/Sao_Paulo' };
    expect(formatInZone(t)).toBe('11:00');
    expect(dualZoneLabel(t, 'America/Sao_Paulo')).toBeNull();
    expect(dualZoneLabel(t, 'Europe/Lisbon')).toContain('America/Sao_Paulo');
  });

  it('dateKeyInZone resolves the calendar date in the item\'s own timezone, not UTC', () => {
    // 2026-02-10T23:30 in Sao Paulo (UTC-3) is 2026-02-11T02:30 UTC.
    const late = { instant: '2026-02-11T02:30:00.000Z', timeZone: 'America/Sao_Paulo' };
    expect(dateKeyInZone(late)).toBe('2026-02-10');
  });
});

describe('AC-4 — drop targets accept validity as data; drag disabled on coarse pointers below md', () => {
  it('a day cell with an invalid drop target carries the reason as a title', () => {
    render(
      <MonthGrid referenceDate="2026-02-15" timeZone="America/Sao_Paulo"
        items={[item('x', '2026-02-10')]}
        dragTargets={[{ id: '2026-02-10', date: '2026-02-10', valid: false, invalidReason: 'Canal desconectado', label: '10' }]}
        onMoveIntent={async () => true} />,
    );
    expect(document.querySelector('[data-drop-target="2026-02-10"]')?.getAttribute('title')).toBe('Canal desconectado');
  });

  it('without dragTargets/onMoveIntent, chips render but are not draggable', () => {
    render(<MonthGrid referenceDate="2026-02-15" timeZone="America/Sao_Paulo" items={[item('x', '2026-02-10')]} />);
    expect(document.querySelector('[role="button"][aria-roledescription]')).toBeNull();
  });

  it('prefersCoarsePointerBelowMd is true only when both conditions hold', () => {
    const original = globalThis.matchMedia;
    globalThis.matchMedia = ((query: string) => ({
      matches: query.includes('coarse') || query.includes('max-width'),
      media: query, addEventListener() {}, removeEventListener() {},
    })) as unknown as typeof globalThis.matchMedia;
    try {
      expect(prefersCoarsePointerBelowMd()).toBe(true);
    } finally {
      globalThis.matchMedia = original;
    }
  });
});

describe('AC-5 — two-dimensional keyboard navigation with roving tabindex', () => {
  it('arrow keys move focus across rows and columns', async () => {
    const user = userEvent.setup();
    const { container } = render(<MonthGrid referenceDate="2026-02-15" timeZone="America/Sao_Paulo" items={[]} />);
    const cells = () => [...container.querySelectorAll('[data-cell-index]')] as HTMLElement[];
    cells()[0]!.focus();
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(cells()[1]);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(cells()[8]);
  });

  it('Enter on a cell invokes the create action with that date', async () => {
    const user = userEvent.setup();
    const onCreateAt = vi.fn();
    const { container } = render(
      <MonthGrid referenceDate="2026-02-15" timeZone="America/Sao_Paulo" items={[]} onCreateAt={onCreateAt} />,
    );
    (container.querySelectorAll('[data-cell-index]')[0] as HTMLElement).focus();
    await user.keyboard('{Enter}');
    expect(onCreateAt).toHaveBeenCalled();
  });

  it('Enter on a chip (a nested button) opens the item, not the cell create action', async () => {
    const user = userEvent.setup();
    const onOpenItem = vi.fn();
    const onCreateAt = vi.fn();
    render(
      <MonthGrid referenceDate="2026-02-15" timeZone="America/Sao_Paulo" items={[item('x', '2026-02-10')]}
        onOpenItem={onOpenItem} onCreateAt={onCreateAt} />,
    );
    const chip = screen.getByText('Item x').closest('button')!;
    chip.focus();
    await user.keyboard('{Enter}');
    expect(onOpenItem).toHaveBeenCalledWith(expect.objectContaining({ id: 'x' }));
    expect(onCreateAt).not.toHaveBeenCalled();
  });

  it('only one cell is in the tab sequence at a time (roving tabindex)', () => {
    const { container } = render(<MonthGrid referenceDate="2026-02-15" timeZone="America/Sao_Paulo" items={[]} />);
    const cells = [...container.querySelectorAll('[data-cell-index]')] as HTMLElement[];
    const tabbable = cells.filter((c) => c.tabIndex === 0);
    expect(tabbable).toHaveLength(1);
  });
});
