/**
 * P24.01 AC-3 — Studio's `md` degraded mode for the cross-client calendar
 * board: §22.2's "boards/grids render as lists" substitution
 * (`calendar-board.tsx`'s own P22.11 AC-5 comment) had a real implementation
 * (`useStudioDegraded()` swapping `MonthGrid` for `AgendaList`, checkboxes
 * for plain text, and the bulk-schedule button for an explanatory line) but
 * zero test coverage — a regression here would have shipped silently,
 * exactly what P24 exists to prevent (epic-P24.md AE2).
 */
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { translate } from '@vyra/ui';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('../src/app/actions/studio-actions', () => ({
  listStudioSocialConnectionsAction: vi.fn().mockResolvedValue({ data: [] }),
  rescheduleStudioPublicationAction: vi.fn().mockResolvedValue({ error: null }),
  scheduleStudioContentItemAction: vi.fn().mockResolvedValue({ error: null }),
}));

import { CalendarBoard, type CalendarBoardEntry, type UnscheduledItem } from '../src/app/studio/distribution/calendar/calendar-board';
import { StudioDegradedProvider } from '../src/lib/studio-degraded-context';

const ENTRY: CalendarBoardEntry = {
  id: 'entry-1',
  contentItemId: 'item-1',
  channelId: 'channel-1',
  platform: 'instagram',
  campaignId: null,
  scheduledFor: '2026-03-10T10:00:00.000Z',
  status: 'scheduled',
  mode: 'AUTO',
  externalPostId: null,
  tenantId: 'tenant-1',
};

const UNSCHEDULED: UnscheduledItem = {
  id: 'unsched-1',
  tenantId: 'tenant-1',
  campaignId: null,
  stateEnteredAt: '2026-03-01T00:00:00.000Z',
};

function renderBoard(degraded: boolean) {
  const tree = (
    <CalendarBoard
      entries={[ENTRY]}
      unscheduledItems={[UNSCHEDULED]}
      tenantId={undefined}
      tenantLabel={(id) => id}
      referenceDate="2026-03-01"
    />
  );
  return render(degraded ? <StudioDegradedProvider degraded={true}>{tree}</StudioDegradedProvider> : tree);
}

describe('P24.01 AC-3 — the board-as-list degradation is present and stated, not silent', () => {
  it('degraded: renders AgendaList (a flat list), not the interactive MonthGrid', () => {
    renderBoard(true);
    // MonthGrid renders a grid landmark; AgendaList does not.
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
  });

  it('degraded: unscheduled items render as plain text, not selectable checkboxes', () => {
    renderBoard(true);
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.getByText(`tenant-1 — ${UNSCHEDULED.id}`)).toBeInTheDocument();
  });

  it('degraded: the bulk-schedule action is replaced by a stated reason, not silently absent', () => {
    renderBoard(true);
    expect(screen.queryByText(translate('studioCalendar.bulkScheduleAction', undefined, { count: 0 }))).not.toBeInTheDocument();
    expect(screen.getByText(translate('studioCalendar.bulkDegradedReason'))).toBeInTheDocument();
  });

  it('full mode: renders the interactive grid, checkboxes and bulk-schedule button, no degraded reason', () => {
    renderBoard(false);
    expect(screen.getByRole('grid')).toBeInTheDocument();
    expect(screen.getAllByRole('checkbox').length).toBeGreaterThan(0);
    expect(screen.queryByText(translate('studioCalendar.bulkDegradedReason'))).not.toBeInTheDocument();
  });
});
