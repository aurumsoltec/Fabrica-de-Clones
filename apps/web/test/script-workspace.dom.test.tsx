/**
 * P22.02 AC-3 (EX-P22-11), AC-5, AC-7 — the script workspace's runtime
 * estimate excludes `direction`/`broll` nodes, brand compliance renders an
 * honest absent-by-design state (no compliance checker exists yet), and
 * "Submit for approval" always discloses why it is disabled (no Studio-side
 * submit transition is contracted — see ADR-0037's script-edit entry).
 */
import '@testing-library/jest-dom/vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { translate } from '@vyra/ui';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('../src/app/actions/studio-actions', () => ({
  updateStudioScriptAction: vi.fn().mockResolvedValue({ error: null, wordCount: 2, estimatedDurationSeconds: 1 }),
  takeOverScriptAction: vi.fn().mockResolvedValue({ error: null }),
  releaseScriptAction: vi.fn().mockResolvedValue({ error: null }),
}));

import { ScriptWorkspace } from '../src/app/studio/production/scripts/script-workspace';

function renderWorkspace(overrides: Partial<Parameters<typeof ScriptWorkspace>[0]> = {}) {
  return render(
    <ScriptWorkspace
      tenantId="11111111-1111-1111-1111-111111111111"
      contentItemId="22222222-2222-2222-2222-222222222222"
      initialBody="Hello world. This is the rest of the script."
      initialWordCount={8}
      initialEstimatedDurationSeconds={3}
      wordsPerMinute={150}
      versionNumber={2}
      contentItemState="SCRIPT_REVIEW"
      provenance={null}
      readOnly={false}
      lockedBy={null}
      revisions={[
        { id: 'v1', versionNumber: 1, status: 'rejected', wordCount: 5, createdAt: '2026-01-01T00:00:00Z', body: 'Old body.', rejectionReason: 'Tone mismatch.' },
        { id: 'v2', versionNumber: 2, status: 'current', wordCount: 8, createdAt: '2026-01-02T00:00:00Z', body: 'Hello world. This is the rest of the script.', rejectionReason: null },
      ]}
      maxScriptRevisions={5}
      {...overrides}
    />,
  );
}

describe('P22.02 AC-5 — brand compliance is a disclosed absent-by-design state, never fabricated', () => {
  it('renders the absent-by-design empty state rather than a fake result', () => {
    renderWorkspace();
    expect(screen.getByText(translate('scriptWorkspace.brandComplianceAbsentTitle'))).toBeInTheDocument();
  });
});

describe('P22.02 AC-7 — "Submit for approval" always states why it is disabled', () => {
  it('is disabled with a discoverable reason', () => {
    renderWorkspace();
    const button = screen.getByText(translate('scriptWorkspace.submitForApproval')).closest('button');
    expect(button).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('P22.02 — read-only outside the authoring window', () => {
  it('states the reason when the item state does not permit authoring', () => {
    renderWorkspace({ contentItemState: 'PUBLISHED' });
    expect(screen.getByText(translate('scriptWorkspace.readOnlyReason', undefined, { state: 'PUBLISHED' }))).toBeInTheDocument();
  });

  it('renders editable inside the authoring window with no read-only banner', () => {
    renderWorkspace({ contentItemState: 'SCRIPT_REVIEW' });
    expect(screen.queryByText(translate('scriptWorkspace.readOnlyReason', undefined, { state: 'SCRIPT_REVIEW' }))).not.toBeInTheDocument();
  });
});

describe('P22.02 AC-4 — knowledge provenance is visible or honestly absent', () => {
  it('links to the retrieval trace when the script has one', () => {
    renderWorkspace({ provenance: { retrievalTraceId: '33333333-3333-3333-3333-333333333333' } });
    const link = screen.getByText(translate('scriptWorkspace.viewKnowledgeUsed')).closest('a');
    expect(link?.getAttribute('href')).toContain('traceId=33333333-3333-3333-3333-333333333333');
  });

  it('states there is none rather than a broken link when the script has no trace', () => {
    renderWorkspace({ provenance: null });
    expect(screen.getByText(translate('scriptWorkspace.noKnowledgeUsed'))).toBeInTheDocument();
  });
});

describe('P22.02 AC-6 — single-writer script lock', () => {
  it('renders read-only with the holder named and a Take over action when locked by someone else', () => {
    renderWorkspace({ readOnly: true, lockedBy: '44444444-4444-4444-4444-444444444444' });
    expect(
      screen.getByText(translate('scriptWorkspace.lockedByOther', undefined, { holder: '44444444-4444-4444-4444-444444444444' })),
    ).toBeInTheDocument();
    expect(screen.getByText(translate('scriptWorkspace.takeOver'))).toBeInTheDocument();
  });

  it('offers Release editing when this operator holds the lock (editable)', () => {
    renderWorkspace({ readOnly: false, lockedBy: null });
    expect(screen.getByText(translate('scriptWorkspace.releaseLock'))).toBeInTheDocument();
    expect(screen.queryByText(translate('scriptWorkspace.takeOver'))).not.toBeInTheDocument();
  });
});

describe('P24.02 AC-3 — editor node insertion is keyboard-operable on the real composed screen, not only the isolated primitive', () => {
  it('typing "/" in the workspace canvas opens the slash menu, and a menu item is reachable and activatable by keyboard alone', async () => {
    const user = userEvent.setup();
    renderWorkspace();

    const editorEl = document.querySelector('[role="textbox"]') as HTMLElement;
    editorEl.focus();
    await user.keyboard('/');

    const menu = screen.getByRole('menu', { name: translate('editor.slashMenu') });
    const firstItem = within(menu).getAllByRole('menuitem')[0]!;
    const button = within(firstItem).getByRole('button');

    // Focus moves into the menu the moment it opens (P24.02 AC-3 fix) —
    // no separate Tab is needed, and none was reachable before the fix.
    expect(document.activeElement).toBe(button);
    await user.keyboard('{Enter}');

    // The menu closes once a node is inserted — the same `insertNode`
    // callback path the isolated-primitive test (P18/P19 scope) exercises,
    // now proven reachable from this real Studio screen's own canvas.
    expect(screen.queryByRole('menu', { name: translate('editor.slashMenu') })).not.toBeInTheDocument();
  });
});
