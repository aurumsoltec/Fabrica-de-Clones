import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { MfaReassertionProvider, SensitiveActionButton } from '../src/index';

/** P23.01 — MFA re-assertion gate (RISK-11). */

function renderGate(overrides: Partial<Parameters<typeof SensitiveActionButton>[0]> = {}) {
  const verifyCode = overrides.verifyCode ?? vi.fn().mockResolvedValue(true);
  const onConfirmed = overrides.onConfirmed ?? vi.fn();
  render(
    <MfaReassertionProvider windowSeconds={overrides.now ? undefined : 300}>
      <SensitiveActionButton
        action="role_change"
        actorLabel="ana@vyra.test"
        label="Alterar papel interno"
        verifyCode={verifyCode}
        onConfirmed={onConfirmed}
        {...overrides}
      />
    </MfaReassertionProvider>,
  );
  return { verifyCode, onConfirmed };
}

describe('AC-1/AC-4 — every sensitive action shows an audit notice before acting', () => {
  it('opening the action shows the audit notice naming the actor, before anything happens', async () => {
    const { onConfirmed } = renderGate();
    await userEvent.click(screen.getByRole('button', { name: 'Alterar papel interno' }));
    expect(screen.getByText(/ana@vyra.test/)).toBeInTheDocument();
    expect(onConfirmed).not.toHaveBeenCalled();
  });
});

describe('AC-2/AC-3 — MFA re-assertion is required, then time-bounded', () => {
  it('confirming the notice opens the MFA code dialog (no prior assertion)', async () => {
    renderGate();
    await userEvent.click(screen.getByRole('button', { name: 'Alterar papel interno' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    expect(screen.getByLabelText('Código MFA')).toBeInTheDocument();
  });

  it('a valid code calls onConfirmed and the action is now recorded as asserted', async () => {
    const { verifyCode, onConfirmed } = renderGate();
    await userEvent.click(screen.getByRole('button', { name: 'Alterar papel interno' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await userEvent.type(screen.getByLabelText('Código MFA'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(onConfirmed).toHaveBeenCalledTimes(1));
    expect(verifyCode).toHaveBeenCalledWith('123456');
  });

  it('an invalid code shows an error and never calls onConfirmed', async () => {
    const verifyCode = vi.fn().mockResolvedValue(false);
    const { onConfirmed } = renderGate({ verifyCode });
    await userEvent.click(screen.getByRole('button', { name: 'Alterar papel interno' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await userEvent.type(screen.getByLabelText('Código MFA'), '000000');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it('AC-3 — within the re-assertion window, a second sensitive action skips the code dialog but still shows the notice', async () => {
    const verifyCode = vi.fn().mockResolvedValue(true);
    const onConfirmed = vi.fn();
    render(
      <MfaReassertionProvider windowSeconds={300}>
        <SensitiveActionButton action="role_change" actorLabel="ana@vyra.test" label="Alterar papel interno" verifyCode={verifyCode} onConfirmed={onConfirmed} />
        <SensitiveActionButton action="session_revoke" actorLabel="ana@vyra.test" label="Revogar sessões" verifyCode={verifyCode} onConfirmed={onConfirmed} />
      </MfaReassertionProvider>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Alterar papel interno' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await userEvent.type(screen.getByLabelText('Código MFA'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(onConfirmed).toHaveBeenCalledTimes(1));
    expect(verifyCode).toHaveBeenCalledTimes(1);

    // Second sensitive action, still within the window: notice shown, no code prompt.
    await userEvent.click(screen.getByRole('button', { name: 'Revogar sessões' }));
    expect(screen.getByText(/ana@vyra.test/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(onConfirmed).toHaveBeenCalledTimes(2));
    expect(verifyCode).toHaveBeenCalledTimes(1); // not called again — the window covered it
    expect(screen.queryByLabelText('Código MFA')).not.toBeInTheDocument();
  });
});
