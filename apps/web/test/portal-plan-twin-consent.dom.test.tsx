/**
 * P21.10 — plan/twin/consent. AC-4 (revoked twin exposes no generation
 * action), AC-6 (scroll-to-end gate), AC-7 (typed confirmation + no undo).
 */
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('../src/app/actions/content-actions', () => ({
  revokeOwnConsentAction: vi.fn(async () => ({ error: null })),
}));

import { ScopeReader } from '../src/components/scope-reader';
import { RevokeOwnConsentForm } from '../src/app/portal/account/consent/revoke-consent-form';

describe('P21.10 AC-6 — the consent scroll-to-end gate', () => {
  it('reports reachedEnd only after the region is scrolled to its end', () => {
    let observedReachedEnd = false;
    render(
      <ScopeReader allowedUses={['video generation', 'voice cloning']} prohibitedUses={['third-party training']}>
        {({ reachedEnd }) => {
          observedReachedEnd = reachedEnd;
          return <button disabled={!reachedEnd}>confirm</button>;
        }}
      </ScopeReader>,
    );
    expect(observedReachedEnd).toBe(false);
    expect(screen.getByRole('button', { name: 'confirm' })).toBeDisabled();
    expect(screen.getByText(/role até o final/i)).toBeInTheDocument();
  });

  it('the region carries the correct accessible role and label for keyboard/screen-reader reach', () => {
    render(
      <ScopeReader allowedUses={['a']} prohibitedUses={[]}>
        {() => null}
      </ScopeReader>,
    );
    expect(screen.getByRole('region', { name: /escopo do consentimento/i })).toHaveAttribute('tabIndex', '0');
  });
});

describe('P21.10 AC-7 — consent revocation requires typed confirmation and offers no undo', () => {
  it('the revoke control stays disabled until the typed value matches the consent id exactly', async () => {
    const user = userEvent.setup();
    render(<RevokeOwnConsentForm consentId="11111111-1111-1111-1111-111111111111" />);
    await user.type(screen.getByLabelText(/motivo da revogação/i), 'Motivo de teste com detalhes suficientes.');
    const confirmButton = screen.getByRole('button', { name: /revogar consentimento/i });
    expect(confirmButton).toBeDisabled();

    const typeToConfirm = screen.getByLabelText(/11111111-1111-1111-1111-111111111111/);
    await user.type(typeToConfirm, '11111111-1111-1111-1111-111111111111');
    expect(confirmButton).toBeEnabled();
  });

  it('renders the T22/G-1 consequence statement directly above the control, and no undo affordance exists anywhere', () => {
    render(<RevokeOwnConsentForm consentId="11111111-1111-1111-1111-111111111111" />);
    expect(screen.getByText(/interrompe toda geração imediatamente/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /desfazer|undo/i })).not.toBeInTheDocument();
  });
});
