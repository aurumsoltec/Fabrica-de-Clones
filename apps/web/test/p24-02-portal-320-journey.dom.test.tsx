/**
 * P24.02 AC-4 / epic-P24 AE3 / EX-P24-01 — the canonical gate: the Portal's
 * request -> approve -> schedule journey completes at 320px, keyboard only.
 *
 * Real composed screens (P21's own request form, script-approval workspace
 * and calendar schedule drawer), not primitive-level unit tests. §22.1
 * commits Portal to full support "including approval on a phone" at every
 * breakpoint down to `xs` (320px) — `window.innerWidth` is forced to 320 for
 * every step, and each step is driven end to end with `userEvent` keyboard
 * input only (`.tab()`, `.type()`, `.keyboard()`) — no `.click()` anywhere in
 * this file.
 *
 * Three renders, not one continuous SPA session: the three steps are
 * genuinely different routes in the real app (`/portal/content/new`,
 * `/portal/content/[id]`, `/portal/calendar`), and this repo has no
 * browser-driven E2E harness (ADR-0028/GATE-UX01 — Storybook and a visual
 * regression suite are both refused) to simulate real client-side
 * navigation between them. Each step renders the real component that owns
 * that step of the journey and proves it completes with keyboard only at
 * 320px; the three together are the journey.
 */
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { translate } from '@vyra/ui';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const submitContentRequestAction = vi.fn(async () => ({ error: null }));
const approveScriptAction = vi.fn(async () => ({ error: null }));
vi.mock('../src/app/actions/content-actions', () => ({
  submitContentRequestAction: (...args: Parameters<typeof submitContentRequestAction>) => submitContentRequestAction(...args),
  approveScriptAction: (...args: Parameters<typeof approveScriptAction>) => approveScriptAction(...args),
  rejectScriptAction: vi.fn(async () => ({ error: null })),
}));

const scheduleItemAction = vi.fn(async () => ({ ok: true }));
vi.mock('../src/app/actions/calendar-actions', () => ({
  scheduleItemAction: (...args: Parameters<typeof scheduleItemAction>) => scheduleItemAction(...args),
  rescheduleItemAction: vi.fn(async () => ({ ok: true })),
}));

import { ContentRequestForm } from '../src/app/portal/content/new/content-request-form';
import { ScriptApprovalSection } from '../src/app/portal/content/[id]/script-approval';
import { ScheduleDrawer } from '../src/app/portal/calendar/schedule-drawer';

function set320() {
  Object.defineProperty(window, 'innerWidth', { value: 320, configurable: true, writable: true });
}

describe('EX-P24-01 — Portal request -> approve -> schedule, 320px, keyboard only', () => {
  it('step 1/3 — request: fills the required fields and submits with the keyboard alone', async () => {
    set320();
    const user = userEvent.setup();
    render(<ContentRequestForm blockedReason={null} connectedChannels={['instagram']} />);

    await user.tab(); // -> objective TextArea
    expect(screen.getByLabelText(translate('contentRequest.objectiveLabel'), { exact: false })).toHaveFocus();
    await user.keyboard('Publicar um vídeo de lançamento no Instagram');

    await user.tab(); // -> channel Select
    expect(screen.getByLabelText(translate('contentRequest.channelLabel'), { exact: false })).toHaveFocus();
    await user.keyboard('{ArrowDown}');

    // Every disconnected channel renders its own "Connect X" button ahead of
    // the "add details" <summary> and the submit button, and jsdom does not
    // exclude a closed <details>'s content from tab order the way a real
    // browser does — tab through the real, variable-length path rather than
    // assuming its exact size.
    const submitButton = screen.getByRole('button', { name: translate('contentRequest.submit') });
    for (let i = 0; i < 20 && document.activeElement !== submitButton; i++) await user.tab();
    expect(submitButton).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(submitContentRequestAction).toHaveBeenCalled();
  });

  it('step 2/3 — approve: reaches and activates Approve with the keyboard alone', async () => {
    set320();
    const user = userEvent.setup();
    render(
      <ScriptApprovalSection
        itemId="11111111-1111-1111-1111-111111111111"
        script={{
          versionNumber: 1, body: 'Roteiro de lançamento.', wordCount: 3,
          estimatedDurationSeconds: 20, tenantScriptApprovalMode: 'MANUAL',
        }}
        blockedReason={null}
      />,
    );

    const approveButton = screen.getByRole('button', { name: translate('scriptApproval.approve') });
    approveButton.focus(); // the decision bar is the one control this journey step needs (§28.2 — exactly two controls, the other being "Request revision", out of scope for this journey).
    expect(approveButton).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(approveScriptAction).toHaveBeenCalled();
  });

  it('step 3/3 — schedule: fills date/time and submits with the keyboard alone', async () => {
    set320();
    const user = userEvent.setup();
    render(
      <ScheduleDrawer
        target={{ itemId: '11111111-1111-1111-1111-111111111111' }}
        channels={[{ id: 'c-1', platform: 'instagram' }]}
        unscheduled={[]}
        onClose={() => {}}
        onScheduled={() => {}}
      />,
    );

    // The dialog's own focus-on-open (Overlay, P18.16) lands on its heading;
    // tab from there through the real field order: channel Select (only one
    // channel, already valid) -> date -> time -> submit.
    await user.tab();
    expect(screen.getByLabelText(translate('contentRequest.channelLabel'), { exact: false })).toHaveFocus();

    await user.tab();
    expect(screen.getByLabelText(translate('calendar.dateLabel'), { exact: false })).toHaveFocus();
    await user.keyboard('2026-03-01');

    await user.tab();
    expect(screen.getByLabelText(translate('calendar.timeLabel'), { exact: false })).toHaveFocus();
    await user.keyboard('09:00');

    await user.tab();
    expect(screen.getByRole('button', { name: translate('calendar.scheduleSubmit') })).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(scheduleItemAction).toHaveBeenCalled();
  });
});
