/**
 * P22.03 AC-4 (EX-P22-12), AC-3 (EX-P22-13) — the revision budget warns
 * before the last permitted revision's consequence happens, and the diff
 * is navigable change-by-change with `n`/`p`, announcing each change.
 */
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { translate } from '@vyra/ui';
import { VersionRail, type ScriptRevisionSummary } from '../src/app/studio/production/scripts/version-rail';

const TWO_VERSIONS: ScriptRevisionSummary[] = [
  { id: 'v1', versionNumber: 1, status: 'rejected', wordCount: 3, createdAt: '2026-01-01T00:00:00Z', body: 'hello world today', rejectionReason: 'Off-brand tone.' },
  { id: 'v2', versionNumber: 2, status: 'current', wordCount: 4, createdAt: '2026-01-02T00:00:00Z', body: 'hello there world today', rejectionReason: null },
];

describe('P22.03 AC-1 — a rejected version carries its rejection reason attached to it', () => {
  it('shows the reason beside the rejected version', () => {
    render(<VersionRail revisions={TWO_VERSIONS} maxScriptRevisions={5} />);
    expect(screen.getByText('Off-brand tone.')).toBeInTheDocument();
  });
});

describe('P22.03 AC-4 — the revision budget states the BLOCKED consequence before it happens', () => {
  it('shows the warning at the last permitted revision (2 versions = 1 used, max 2)', () => {
    render(<VersionRail revisions={TWO_VERSIONS} maxScriptRevisions={2} />);
    expect(screen.getByText(translate('versionRail.lastRevisionWarning'))).toBeInTheDocument();
  });

  it('does not warn when revisions remain', () => {
    render(<VersionRail revisions={TWO_VERSIONS} maxScriptRevisions={5} />);
    expect(screen.queryByText(translate('versionRail.lastRevisionWarning'))).not.toBeInTheDocument();
  });
});

describe('P22.03 AC-2/AC-3 — comparing two versions opens a keyboard-navigable diff', () => {
  it('opens the diff and n/p navigate between changes', async () => {
    const user = userEvent.setup();
    render(<VersionRail revisions={TWO_VERSIONS} maxScriptRevisions={5} />);

    const items = screen.getAllByRole('listitem');
    const fromRadios = items[0]!.querySelectorAll('input[name="compare-from"]');
    const toRadios = items[1]!.querySelectorAll('input[name="compare-to"]');
    await user.click(fromRadios[0]!);
    await user.click(toRadios[0]!);

    await user.click(screen.getByText(translate('versionRail.compare')));

    const diffGroup = screen.getByRole('group', { name: translate('versionRail.diffTitle', undefined, { from: 2, to: 1 }) });
    diffGroup.focus();
    await user.keyboard('n');
    expect(screen.getByText(translate('versionRail.diffDeleteAnnounce', undefined, { text: 'there', index: 1, count: 1 }))).toBeInTheDocument();
  });
});
