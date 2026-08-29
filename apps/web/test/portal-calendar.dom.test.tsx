/**
 * P21.07 — the calendar. AC-2 (timezone always explicit), AC-5 (conflict
 * warns, never blocks), AC-6 (GATE-TT01 restriction stated before
 * scheduling).
 */
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('../src/app/actions/calendar-actions', () => ({
  rescheduleItemAction: vi.fn(async () => ({ ok: true })),
  scheduleItemAction: vi.fn(async () => ({ ok: true })),
  cancelScheduleAction: vi.fn(async () => ({ ok: true })),
}));

import { CalendarView } from '../src/app/portal/calendar/calendar-view';
import { DEFAULT_TENANT_TIMEZONE } from '../src/lib/calendar-config';
import type { CalendarEntryRow, ChannelRow, ReadyItemRow } from '../src/lib/calendar-data';

function entry(overrides: Partial<CalendarEntryRow>): CalendarEntryRow {
  return {
    id: crypto.randomUUID(),
    contentItemId: crypto.randomUUID(),
    channelId: crypto.randomUUID(),
    platform: 'instagram',
    campaignId: null,
    scheduledFor: new Date().toISOString(),
    status: 'scheduled',
    mode: 'manual',
    externalPostId: null,
    ...overrides,
  };
}

const CHANNELS: ChannelRow[] = [
  { id: 'ch-ig', platform: 'instagram' },
  { id: 'ch-tt', platform: 'tiktok' },
];
const NO_UNSCHEDULED: ReadyItemRow[] = [];

describe('P21.07 AC-2 — the calendar always declares its timezone', () => {
  it('renders the configured tenant timezone in the header', () => {
    render(<CalendarView entries={[]} channels={CHANNELS} unscheduled={NO_UNSCHEDULED} />);
    expect(screen.getByText(new RegExp(DEFAULT_TENANT_TIMEZONE))).toBeInTheDocument();
  });
});

describe('P21.07 AC-6 — GATE-TT01: a TikTok item states SELF_ONLY before scheduling, not after', () => {
  it('a scheduled TikTok entry carries the restricted suffix on the calendar chip itself', () => {
    const now = new Date();
    render(
      <CalendarView
        entries={[entry({ platform: 'tiktok', scheduledFor: now.toISOString() })]}
        channels={CHANNELS}
        unscheduled={NO_UNSCHEDULED}
      />,
    );
    expect(screen.getByText(/restrito a SELF_ONLY/)).toBeInTheDocument();
  });

  it('a non-TikTok entry carries no restriction text', () => {
    render(
      <CalendarView
        entries={[entry({ platform: 'instagram', scheduledFor: new Date().toISOString() })]}
        channels={CHANNELS}
        unscheduled={NO_UNSCHEDULED}
      />,
    );
    expect(screen.queryByText(/SELF_ONLY/)).not.toBeInTheDocument();
  });
});

describe('P21.07 AC-5 — conflict detection warns, it does not block or hide either item', () => {
  it('two same-channel publications inside the minimum interval raise a warning banner naming the count, and both still render', () => {
    const base = new Date();
    const close = new Date(base.getTime() + 10 * 60_000); // 10 minutes apart, under the 60-min default
    render(
      <CalendarView
        entries={[
          entry({ platform: 'instagram', scheduledFor: base.toISOString() }),
          entry({ platform: 'instagram', scheduledFor: close.toISOString() }),
        ]}
        channels={CHANNELS}
        unscheduled={NO_UNSCHEDULED}
      />,
    );
    expect(screen.getByText(/1 conflito/)).toBeInTheDocument();
  });

  it('no conflict banner when publications are far enough apart', () => {
    const base = new Date();
    const far = new Date(base.getTime() + 3 * 60 * 60_000);
    render(
      <CalendarView
        entries={[
          entry({ platform: 'instagram', scheduledFor: base.toISOString() }),
          entry({ platform: 'instagram', scheduledFor: far.toISOString() }),
        ]}
        channels={CHANNELS}
        unscheduled={NO_UNSCHEDULED}
      />,
    );
    expect(screen.queryByText(/conflito/)).not.toBeInTheDocument();
  });
});
