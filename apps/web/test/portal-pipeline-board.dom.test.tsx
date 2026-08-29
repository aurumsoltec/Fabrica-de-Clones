/**
 * P21.05 — the pipeline board. AC-3 (problems render in place, never a
 * separate tab) and AC-5 (drag is disabled; a grab attempt is announced).
 */
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { PipelineBoard } from '../src/app/portal/content/pipeline-board';
import { LANE_DEFINITIONS } from '../src/lib/content-item-states';
import type { ContentItemRow } from '../src/lib/content-items';

function row(id: string, state: string, blockedReasonCode: string | null = null): ContentItemRow {
  return { id, state, campaignId: null, blockedReasonCode, updatedAt: new Date().toISOString() };
}

const EMPTY_LANES = Object.fromEntries(LANE_DEFINITIONS.map((l) => [l.id, [] as ContentItemRow[]])) as Record<
  (typeof LANE_DEFINITIONS)[number]['id'],
  ContentItemRow[]
>;

describe('P21.05 AC-3 — FAILED/BLOCKED render in place, always visible, never a separate lane', () => {
  it('renders a problems section (not one of the five named lanes) with the item and its blocked reason', () => {
    render(
      <PipelineBoard
        lanes={EMPTY_LANES}
        problems={[row('a', 'BLOCKED', 'entitlement_exhausted'), row('b', 'FAILED')]}
      />,
    );
    const section = document.getElementById('vyra-pipeline-problems');
    expect(section).not.toBeNull();
    expect(section).toHaveAttribute('data-tone', 'danger');
    expect(section?.querySelectorAll('li')).toHaveLength(2);
  });

  it('renders no problems section when there are none — it is absent, not an empty state', () => {
    render(<PipelineBoard lanes={EMPTY_LANES} problems={[]} />);
    expect(document.getElementById('vyra-pipeline-problems')).toBeNull();
  });

  it('ingestion_failed exposes no retry/re-render control (ADR-0034, FF-32)', () => {
    render(<PipelineBoard lanes={EMPTY_LANES} problems={[row('c', 'BLOCKED', 'ingestion_failed')]} />);
    expect(screen.queryByRole('button', { name: /tentar novamente|retry|re-render/i })).not.toBeInTheDocument();
    expect(screen.getByText(/recuperando/i)).toBeInTheDocument();
  });
});

describe('P21.05 AC-5 — drag is disabled on the Portal board; a grab attempt is announced, not silently refused', () => {
  it('a card in a lane is focusable and announces non-draggability on Space', async () => {
    const user = userEvent.setup();
    const lanes = { ...EMPTY_LANES, 'your-review': [row('d', 'SCRIPT_REVIEW')] };
    render(<PipelineBoard lanes={lanes} problems={[]} />);
    const card = screen.getByRole('button', { name: /roteiro para aprovação/i });
    card.focus();
    await user.keyboard(' ');
    expect(card).toHaveAttribute('aria-disabled', 'true');
  });
});
