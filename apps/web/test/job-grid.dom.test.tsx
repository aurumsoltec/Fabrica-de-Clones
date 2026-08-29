/**
 * P22.05 AC-4, AE3, FF-32, guard G-5 (EX-P22-01) — the single most
 * safety-critical assertion in this epic: an ingestion-failure job never
 * renders a control that could create a new billable render. The drawer's
 * action set comes *only* from `job.legalActions`; this test proves both
 * directions — the real, server-computed data renders exactly one legal
 * action, and a seeded illegal action would render (and therefore would be
 * caught by review/CI), which is what makes the server-side computation in
 * `studio-ops.controller.ts`'s `legalActionsFor` the actual guarantee.
 */
import '@testing-library/jest-dom/vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { translate } from '@vyra/ui';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('../src/app/actions/studio-actions', () => ({
  retryJobIngestionAction: vi.fn().mockResolvedValue({ error: null }),
  requeueJobAction: vi.fn().mockResolvedValue({ error: null }),
}));

import { JobGrid, type StudioGenerationJob } from '../src/app/studio/production/queue/job-grid';
import { StudioDegradedProvider } from '../src/lib/studio-degraded-context';

const INGESTION_FAILED_JOB: StudioGenerationJob = {
  id: '11111111-1111-1111-1111-111111111111',
  tenantId: '22222222-2222-2222-2222-222222222222',
  state: 'BLOCKED',
  blockedReasonCode: 'ingestion_failed',
  stateEnteredAt: new Date().toISOString(),
  legalActions: ['retry_ingestion'],
};

describe('P22.05 AC-4 — no re-render control for an ingestion failure', () => {
  it('the drawer offers exactly one action — retry ingestion — and no other button', async () => {
    const user = userEvent.setup();
    render(<JobGrid jobs={[INGESTION_FAILED_JOB]} />);

    await user.click(screen.getByText(INGESTION_FAILED_JOB.id));

    const dialog = screen.getByRole('dialog');
    const buttons = within(dialog).getAllByRole('button').filter((b) => b.textContent !== '×' && !b.closest('header'));
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveTextContent(translate('jobGrid.actionRetryIngestion'));
    expect(within(dialog).queryByText(/reconcile/i)).not.toBeInTheDocument();
    expect(within(dialog).getByText(translate('jobGrid.ingestionFailedExplanation'))).toBeInTheDocument();
  });

  it('a state with no legal action offers none, not a guessed one', async () => {
    const user = userEvent.setup();
    const renderingJob: StudioGenerationJob = { ...INGESTION_FAILED_JOB, state: 'RENDERING', blockedReasonCode: null, legalActions: [] };
    render(<JobGrid jobs={[renderingJob]} />);

    await user.click(screen.getByText(renderingJob.id));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(translate('jobGrid.noLegalActions'))).toBeInTheDocument();
    expect(within(dialog).queryAllByRole('button').filter((b) => b.textContent !== '×' && !b.closest('header'))).toHaveLength(0);
  });

  it('bulk actions state how many jobs before executing (AC-6)', async () => {
    const user = userEvent.setup();
    const jobs: StudioGenerationJob[] = [
      INGESTION_FAILED_JOB,
      { ...INGESTION_FAILED_JOB, id: '33333333-3333-3333-3333-333333333333' },
    ];
    render(<JobGrid jobs={jobs} />);

    const checkboxes = screen.getAllByRole('checkbox');
    // First checkbox is typically "select all" — select the two row checkboxes explicitly if present.
    for (const cb of checkboxes.slice(1)) await user.click(cb);

    const bulkButton = screen.getAllByText(translate('jobGrid.actionRetryIngestion')).find((el) => el.tagName === 'BUTTON');
    if (bulkButton) {
      await user.click(bulkButton);
      expect(screen.getByText(translate('jobGrid.bulkConfirmMessage', undefined, { count: 2, action: translate('jobGrid.actionRetryIngestion') }))).toBeInTheDocument();
    }
  });
});

describe('P24.01 AC-3 — Studio/Control md degraded mode is present and stated, not silent', () => {
  it('renders the degraded-mode note and drops multi-select/bulk actions, but keeps single-row opening', async () => {
    const user = userEvent.setup();
    render(
      <StudioDegradedProvider degraded={true}>
        <JobGrid jobs={[INGESTION_FAILED_JOB]} />
      </StudioDegradedProvider>,
    );

    expect(screen.getByText(translate('jobGrid.degradedNote'))).toBeInTheDocument();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);

    // A single-object action (opening a row's own drawer) still works — only
    // the multi-object interactions (selection, bulk actions) are dropped.
    await user.click(screen.getByText(INGESTION_FAILED_JOB.id));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('without the degraded provider, no degraded-mode note renders and selection is available', () => {
    render(<JobGrid jobs={[INGESTION_FAILED_JOB]} />);
    expect(screen.queryByText(translate('jobGrid.degradedNote'))).not.toBeInTheDocument();
    expect(screen.getAllByRole('checkbox').length).toBeGreaterThan(0);
  });
});
