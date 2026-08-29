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

import { QaForm } from '../src/app/studio/production/qa/qa-form';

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
