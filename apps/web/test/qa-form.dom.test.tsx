/**
 * P22.06 AC-2, AE4, FF-33 (EX-P22-17) — a verdict cannot be recorded
 * without an explicit human decision: the submit control stays disabled,
 * with the reason stated, until an operator actually picks pass or fail.
 * There is no pre-selected radio value a keyboard user could submit past
 * without ever touching the verdict control.
 */
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { translate } from '@vyra/ui';

vi.mock('server-only', () => ({}));
vi.mock('../src/app/actions/studio-actions', () => ({
  submitQaVerdictAction: vi.fn().mockResolvedValue({ error: null }),
}));

import { QaForm, type QaChecklistItemRef } from '../src/app/studio/production/qa/qa-form';

describe('P22.06 AC-2 — no automatic verdict path', () => {
  it('the submit button is disabled with a stated reason before any verdict is chosen', () => {
    render(<QaForm />);
    const submit = screen.getByText(translate('studioQa.submit')).closest('button')!;
    expect(submit).toHaveAttribute('aria-disabled', 'true');
    expect(submit).toHaveAccessibleDescription(translate('studioQa.verdictRequiredReason'));
  });

  it('neither radio option starts checked', () => {
    render(<QaForm />);
    for (const radio of screen.getAllByRole('radio')) {
      expect(radio).not.toBeChecked();
    }
  });

  it('submit becomes available only after an explicit choice', async () => {
    const user = userEvent.setup();
    render(<QaForm />);
    await user.click(screen.getByLabelText(translate('studioQa.verdictPass')));
    const submit = screen.getByText(translate('studioQa.submit')).closest('button')!;
    expect(submit).not.toHaveAttribute('aria-disabled', 'true');
  });
});

describe('P22.06 AC-3 — submitting requires confirming each checklist item, not the form as a whole', () => {
  const ITEMS: QaChecklistItemRef[] = [
    { id: 'item-1', label: 'Audio matches script' },
    { id: 'item-2', label: 'No prohibited claim', aiSuggested: true },
  ];

  it('starts every item unconfirmed, including an AI-suggested one, and blocks submit until all are confirmed', async () => {
    const user = userEvent.setup();
    render(<QaForm checklistItems={ITEMS} />);

    for (const checkbox of screen.getAllByRole('checkbox')) {
      expect(checkbox).not.toBeChecked();
    }
    expect(screen.getByText(translate('studioQa.checklistAiSuggested'))).toBeInTheDocument();

    await user.click(screen.getByLabelText(translate('studioQa.verdictPass')));
    const submit = screen.getByText(translate('studioQa.submit')).closest('button')!;
    expect(submit).toHaveAttribute('aria-disabled', 'true');
    expect(submit).toHaveAccessibleDescription(translate('studioQa.checklistRequiredReason'));

    await user.click(screen.getByLabelText('Audio matches script'));
    expect(submit).toHaveAttribute('aria-disabled', 'true'); // one of two still unconfirmed

    await user.click(screen.getByLabelText('No prohibited claim'));
    expect(submit).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('renders no checklist gate when the tenant has no configured items', () => {
    render(<QaForm checklistItems={[]} />);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
