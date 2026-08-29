/**
 * P24.02 AC-4 — the Studio journey: script -> QA verdict, keyboard only.
 *
 * `script-workspace.tsx`'s "Submit for approval" button is unconditionally
 * disabled today, honestly (`scriptWorkspace.submitDisabledReason`: "client
 * review is automatic from the item state; there is no manual Studio submit
 * action yet" — the real transition is T04, a system transition once
 * `OutputValidator` passes, not a manual click). This journey therefore
 * proves what the real product actually has a keyboard path for: the
 * editor's own save (real keystrokes into the ProseMirror surface, the same
 * pattern `packages/ui/test/script-editor.dom.test.tsx` establishes — a
 * synthetic `input` event does not reach ProseMirror's `DOMObserver`, only
 * real key events do), then a QA_REVIEWER's verdict, keyboard-only,
 * end to end.
 */
import '@testing-library/jest-dom/vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { translate } from '@vyra/ui';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const updateStudioScriptAction = vi.fn(async () => ({ error: null, wordCount: 5, estimatedDurationSeconds: 20 }));
const submitQaVerdictAction = vi.fn(async () => ({ error: null }));
vi.mock('../src/app/actions/studio-actions', () => ({
  updateStudioScriptAction: (...args: Parameters<typeof updateStudioScriptAction>) => updateStudioScriptAction(...args),
  takeOverScriptAction: vi.fn(async () => ({ error: null })),
  releaseScriptAction: vi.fn(async () => ({ error: null })),
  submitQaVerdictAction: (...args: Parameters<typeof submitQaVerdictAction>) => submitQaVerdictAction(...args),
}));

import { ScriptWorkspace } from '../src/app/studio/production/scripts/script-workspace';
import { QaForm } from '../src/app/studio/production/qa/qa-form';

describe('the Studio journey: script save -> QA verdict, keyboard only', () => {
  it('step 1/2 — script: a real keystroke into the editor triggers the save action', async () => {
    const user = userEvent.setup();
    render(
      <ScriptWorkspace
        tenantId="11111111-1111-1111-1111-111111111111"
        contentItemId="22222222-2222-2222-2222-222222222222"
        initialBody="Abertura do roteiro."
        initialWordCount={3}
        initialEstimatedDurationSeconds={15}
        wordsPerMinute={150}
        versionNumber={1}
        contentItemState="SCRIPTING"
        provenance={null}
        readOnly={false}
        revisions={[]}
        maxScriptRevisions={3}
        lockedBy={null}
      />,
    );

    // "Submit for approval" is soft-disabled with a reason (Button's
    // disabledReason contract, P24.02 AC-6 — aria-disabled, not the native
    // attribute, so it stays discoverable) by design (see file header) —
    // proved here rather than assumed, so this journey does not silently
    // depend on a control that does not actually work.
    const submitForApproval = screen.getByRole('button', { name: translate('scriptWorkspace.submitForApproval') });
    expect(submitForApproval.getAttribute('aria-disabled')).toBe('true');

    const editorEl = document.querySelector('[role="textbox"]') as HTMLElement;
    expect(editorEl).toBeTruthy();
    editorEl.focus();
    await user.keyboard(' Mais uma frase.');
    // ScriptWorkspace does not override ScriptEditor's default 2000ms
    // autosave idle period (AUTOSAVE_IDLE_MS).
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 2300)); });

    expect(updateStudioScriptAction).toHaveBeenCalled();
  }, 10_000);

  it('step 2/2 — QA verdict: selects Pass and submits with the keyboard alone', async () => {
    const user = userEvent.setup();
    render(<QaForm contentItemId="22222222-2222-2222-2222-222222222222" tenantId="11111111-1111-1111-1111-111111111111" />);

    await user.tab(); // -> first radio (Pass)
    expect(screen.getByRole('radio', { name: translate('studioQa.verdictPass') })).toHaveFocus();
    await user.keyboard(' '); // Space selects the focused radio.

    const submitButton = screen.getByRole('button', { name: translate('studioQa.submit') });
    expect(submitButton).not.toBeDisabled();
    for (let i = 0; i < 10 && document.activeElement !== submitButton; i++) await user.tab();
    expect(submitButton).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(submitQaVerdictAction).toHaveBeenCalled();
  });
});
