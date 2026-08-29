/**
 * P24.02 AC-3 — complex interactions, proved on real composed screens
 * (not re-deriving what P18/P19's own primitive-level tests already prove
 * for `MonthGrid`'s 2D grid navigation, `Draggable`'s keyboard drag
 * equivalent, and `MediaPlayer`'s keyboard map — this file proves each
 * still works once wired into the real screen that uses it).
 *
 * `DataGrid`'s virtual-boundary keyboard navigation is exercised at the
 * composed-screen level by `p24-02-keyboard-focus-conformance.dom.test.tsx`
 * (JobGrid/UsersGrid, Enter-to-open a focused row) — the virtualizer's own
 * generic windowing logic is proved once, at the primitive level
 * (`packages/ui/test/grid.dom.test.tsx`), and transfers to every composed
 * grid the same way `Overlay`'s focus-restore fix transfers to every
 * composed overlay: the guarantee is in the shared primitive, not
 * re-derived per screen.
 *
 * `PipelineBoard` (Portal) is deliberately non-draggable everywhere (its
 * own AC-5: the client's only pipeline write is scheduling a READY item,
 * done elsewhere) — every card renders through the real `Draggable`
 * primitive with `draggable={false}`, so there is no drag interaction to
 * exercise there. The one real Portal drag interaction is the calendar's
 * drag-to-reschedule (`CalendarView`'s `MonthGrid`), exercised below.
 */
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const rescheduleItemAction = vi.fn(async () => ({ ok: true }));
vi.mock('../src/app/actions/calendar-actions', () => ({
  rescheduleItemAction: (...args: Parameters<typeof rescheduleItemAction>) => rescheduleItemAction(...args),
}));

const requestSignedMediaUrl = vi.fn(async () => ({
  url: 'https://cdn.example.com/v.mp4?Signature=a&Key-Pair-Id=b',
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
}));
vi.mock('../src/app/actions/content-actions', () => ({
  requestSignedMediaUrl: (...args: Parameters<typeof requestSignedMediaUrl>) => requestSignedMediaUrl(...args),
}));

import { CalendarView } from '../src/app/portal/calendar/calendar-view';
import { ReadOnlyVideo } from '../src/app/portal/content/[id]/read-only-video';

describe('MonthGrid on a real composed screen (CalendarView): 2D keyboard navigation', () => {
  it('ArrowRight/ArrowDown move focus across the real grid, not just a stub grid in isolation', async () => {
    const user = userEvent.setup();
    render(<CalendarView entries={[]} channels={[{ id: 'c-1', platform: 'instagram' }]} unscheduled={[]} />);

    const grid = screen.getByRole('grid', { name: /calendário|calendar/i });
    const cells = grid.querySelectorAll('[role="gridcell"][tabindex]');
    expect(cells.length).toBeGreaterThan(1);

    (cells[0] as HTMLElement).focus();
    const startCell = document.activeElement;
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).not.toBe(startCell);
    expect(document.activeElement?.getAttribute('role')).toBe('gridcell');
  });
});

describe('drag-to-reschedule on a real composed screen (CalendarView): keyboard equivalent', () => {
  it('Space picks up a scheduled entry, an arrow key proposes a new date, Space drops it, triggering the real reschedule action', async () => {
    const user = userEvent.setup();
    const today = new Date().toISOString().slice(0, 10);
    render(
      <CalendarView
        entries={[{
          id: 'entry-1', contentItemId: 'item-1', channelId: 'c-1', platform: 'instagram',
          campaignId: null, scheduledFor: `${today}T14:00:00.000Z`, status: 'scheduled', mode: 'auto', externalPostId: null,
        }]}
        channels={[{ id: 'c-1', platform: 'instagram' }]}
        unscheduled={[]}
      />,
    );

    // Draggable's own role="button" carries aria-roledescription, unique
    // among this screen's several other "instagram"-labelled buttons
    // (the view switch, channel selects elsewhere).
    const card = document.querySelector('[aria-roledescription]') as HTMLElement;
    expect(card).not.toBeNull();
    card.focus();
    await user.keyboard(' '); // lift
    await user.keyboard('{ArrowRight}'); // propose the next day
    await user.keyboard(' '); // drop

    expect(rescheduleItemAction).toHaveBeenCalled();
  });
});

describe('MediaPlayer keyboard map on a real composed screen (ReadOnlyVideo)', () => {
  it('Space toggles play once the signed source has loaded, and ArrowRight seeks', async () => {
    const user = userEvent.setup();
    const { container } = render(<ReadOnlyVideo itemId="item-1" />);

    const group = await screen.findByRole('group');
    const video = container.querySelector('video')!;
    Object.defineProperty(video, 'paused', { value: true, configurable: true });
    video.play = vi.fn().mockResolvedValue(undefined) as unknown as typeof video.play;
    Object.defineProperty(video, 'currentTime', { value: 10, writable: true, configurable: true });

    group.focus();
    await user.keyboard(' ');
    expect(video.play).toHaveBeenCalled();

    await user.keyboard('{ArrowRight}');
    expect(video.currentTime).toBe(15);
  });
});
