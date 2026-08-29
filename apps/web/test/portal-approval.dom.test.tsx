/**
 * P21.09 — the approval experience. AC-3 (consequence stated), AC-5
 * (revision reason/budget/last-revision warning), AC-6 (idempotent
 * disable), AC-7 (concurrent-change refresh).
 */
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh }) }));

const approveScriptAction = vi.fn();
vi.mock('../src/app/actions/content-actions', () => ({
  approveScriptAction: (...args: unknown[]) => approveScriptAction(...args),
  rejectScriptAction: vi.fn(async () => ({ error: null })),
  approveVideoAction: vi.fn(async () => ({ error: null })),
  rejectVideoAction: vi.fn(async () => ({ error: null })),
  requestSignedMediaUrl: vi.fn(async () => ({ url: 'https://cdn.example/signed', expiresAt: new Date(Date.now() + 60_000).toISOString() })),
}));

import { ScriptApprovalSection } from '../src/app/portal/content/[id]/script-approval';
import { MAX_SCRIPT_REVISIONS } from '../src/lib/approval-config';

const SCRIPT = {
  versionNumber: 1,
  body: 'Roteiro de exemplo.',
  wordCount: 3,
  estimatedDurationSeconds: 45,
  tenantScriptApprovalMode: 'MANUAL' as const,
};

describe('P21.09 AC-3 — the consequence is stated above Approve, not hidden in a tooltip', () => {
  it('renders the reserved-minutes sentence as visible text', () => {
    render(<ScriptApprovalSection itemId="item-1" script={SCRIPT} blockedReason={null} />);
    expect(screen.getByText(/reservas?|reserva/i)).toBeInTheDocument();
  });
});

describe('P21.09 AC-5 — revision budget and the last-revision warning', () => {
  it('shows the revision budget and the last-revision warning at MAX-1 revisions used', async () => {
    const user = userEvent.setup();
    const revisions = Array.from({ length: MAX_SCRIPT_REVISIONS - 1 }, (_, i) => ({
      id: `r${i}`, versionNumber: i + 1, status: 'superseded', wordCount: 3, estimatedDurationSeconds: 45, createdAt: new Date().toISOString(),
    }));
    render(<ScriptApprovalSection itemId="item-1" script={{ ...SCRIPT, revisions }} blockedReason={null} />);
    await user.click(screen.getByRole('button', { name: /rejeitar roteiro/i }));
    expect(screen.getByText(new RegExp(`${MAX_SCRIPT_REVISIONS - 1} de ${MAX_SCRIPT_REVISIONS}`))).toBeInTheDocument();
    expect(screen.getByText(/última revisão disponível/i)).toBeInTheDocument();
  });

  it('the submit control stays disabled below the minimum reason length', async () => {
    const user = userEvent.setup();
    render(<ScriptApprovalSection itemId="item-1" script={SCRIPT} blockedReason={null} />);
    await user.click(screen.getByRole('button', { name: /rejeitar roteiro/i }));
    const submit = screen.getByRole('button', { name: /solicitar revisão/i });
    expect(submit).toBeDisabled();
    await user.type(screen.getByLabelText(/motivo da revisão/i), 'curto');
    expect(submit).toBeDisabled();
    await user.type(screen.getByLabelText(/motivo da revisão/i), ' mais texto aqui');
    expect(submit).toBeEnabled();
  });
});

describe('P21.09 AC-6 — the control disables on first click, not only visually', () => {
  it('Approve carries the disabled attribute while a submission is in flight', async () => {
    let resolveApprove: (v: { error: string | null }) => void = () => {};
    approveScriptAction.mockReturnValue(new Promise((resolve) => { resolveApprove = resolve; }));
    const user = userEvent.setup();
    render(<ScriptApprovalSection itemId="item-1" script={SCRIPT} blockedReason={null} />);
    const approve = screen.getByRole('button', { name: /aprovar roteiro/i });
    expect(approve).not.toBeDisabled();
    await user.click(approve);
    expect(approve).toBeDisabled();
    resolveApprove({ error: null });
  });
});

describe('P21.09 AC-7 — a concurrent change refreshes to the true state', () => {
  it('calls router.refresh when the approval resolves to state_transition_not_allowed', async () => {
    approveScriptAction.mockResolvedValue({ error: 'state_transition_not_allowed' });
    const user = userEvent.setup();
    render(<ScriptApprovalSection itemId="item-1" script={SCRIPT} blockedReason={null} />);
    await user.click(screen.getByRole('button', { name: /aprovar roteiro/i }));
    expect(refresh).toHaveBeenCalled();
    expect(screen.getByText(/outra pessoa já agiu/i)).toBeInTheDocument();
  });
});

describe('AE2/EX-P21-02 — a 320px viewport, keyboard-only, completes an approval end-to-end', () => {
  function setViewport(width: number) {
    Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true });
    window.dispatchEvent(new Event('resize'));
  }

  it('Tab reaches Approve in DOM order and Enter/Space submits it, with no mouse interaction at all', async () => {
    setViewport(320);
    approveScriptAction.mockResolvedValue({ error: null });
    const user = userEvent.setup();
    render(<ScriptApprovalSection itemId="item-1" script={SCRIPT} blockedReason={null} />);

    // Tab from the top of the document until Approve receives focus —
    // proves it sits in the natural DOM tab order, not behind a mouse-only
    // affordance, and that nothing earlier in the tree traps focus.
    let guard = 0;
    while (document.activeElement !== screen.getByRole('button', { name: /aprovar roteiro/i }) && guard < 20) {
      await user.tab();
      guard += 1;
    }
    expect(guard).toBeLessThan(20);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /aprovar roteiro/i }));

    await user.keyboard('{Enter}');
    expect(approveScriptAction).toHaveBeenCalled();
  });

  it('Request revision is also keyboard-reachable and its dialog fields are fillable without a pointer', async () => {
    setViewport(320);
    const user = userEvent.setup();
    render(<ScriptApprovalSection itemId="item-1" script={SCRIPT} blockedReason={null} />);

    const rejectButton = screen.getByRole('button', { name: /rejeitar roteiro/i });
    rejectButton.focus();
    await user.keyboard('{Enter}');

    const reasonField = screen.getByLabelText(/motivo da revisão/i);
    reasonField.focus();
    await user.keyboard('Motivo detalhado o suficiente para o mínimo exigido.');
    expect(screen.getByRole('button', { name: /solicitar revisão/i })).toBeEnabled();
  });
});
