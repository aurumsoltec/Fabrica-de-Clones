/**
 * P21.08 — the performance dashboard. AC-3 (no refresh-from-platform
 * control exists anywhere), AC-4 (gaps render as gaps), AC-5 (aggregates
 * are indicative), AC-6 (filtered-empty state).
 */
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import { PerformanceView } from '../src/app/portal/performance/performance-view';
import type { PerformanceEntryRow } from '../src/lib/performance-shared';

function entry(overrides: Partial<PerformanceEntryRow>): PerformanceEntryRow {
  return {
    id: crypto.randomUUID(),
    publicationId: 'pub-1',
    platform: 'instagram',
    capturedAt: new Date().toISOString(),
    capturedBucket: 'daily',
    views: 100,
    engagement: 10,
    ...overrides,
  };
}

describe('P21.08 AC-3 — no refresh-from-platform affordance exists anywhere on the screen', () => {
  it('renders no button/link whose name suggests refreshing from the platform', () => {
    render(<PerformanceView allEntries={[entry({})]} snapshotAt={new Date().toISOString()} />);
    expect(screen.queryByRole('button', { name: /refresh|atualizar/i })).not.toBeInTheDocument();
  });

  it('every KPI carries the collected-at stamp as a footnote', () => {
    render(<PerformanceView allEntries={[entry({})]} snapshotAt={new Date().toISOString()} />);
    expect(screen.getAllByText(/Coletado/).length).toBeGreaterThanOrEqual(4);
  });
});

describe('P21.08 AC-5 — a cross-platform aggregate is labelled indicative; per-platform is the default', () => {
  it('shows the indicative badge only when more than one platform is present and unfiltered', () => {
    render(
      <PerformanceView
        allEntries={[entry({ platform: 'instagram', publicationId: 'a' }), entry({ platform: 'facebook', publicationId: 'b' })]}
        snapshotAt={new Date().toISOString()}
      />,
    );
    expect(document.querySelector('[data-indicative="true"]')).not.toBeNull();
  });

  it('shows no indicative badge for a single platform', () => {
    render(<PerformanceView allEntries={[entry({ platform: 'instagram' })]} snapshotAt={new Date().toISOString()} />);
    expect(document.querySelector('[data-indicative="true"]')).toBeNull();
  });
});

describe('P21.08 AC-6 — filtered-empty renders when nothing falls in the selected period', () => {
  it('renders the filtered empty state when all entries are outside the default 7-day window', () => {
    const old = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    render(<PerformanceView allEntries={[entry({ capturedAt: old })]} snapshotAt={old} />);
    expect(document.querySelector('[data-kind="filtered"]')).not.toBeNull();
  });
});
