/**
 * P24.02 AC-4 — the Control journey: tenant suspension with MFA
 * re-assertion, keyboard only.
 *
 * `ControlDangerousAction` (apps/web/src/components/control-dangerous-
 * action.tsx) is the real composition every Control destructive action
 * uses: type-to-confirm (`DestructiveConfirm`) followed by a real MFA
 * challenge (`MfaCodePrompt`, the same primitive `SensitiveActionButton`
 * uses) whenever the operator is outside the reassertion window — which a
 * fresh `MfaReassertionProvider` always is. Focus return: the MFA dialog is
 * an `Overlay`, whose own close-focus-restore (P18.16, and P24.02's own
 * unmount-cleanup fix) is exercised here for real by closing it via a
 * successful verification, not by asserting the primitive's behaviour a
 * second time.
 */
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { translate, MfaReassertionProvider } from '@vyra/ui';

vi.mock('server-only', () => ({}));

const updateTenantStatusAction = vi.fn(async () => ({ error: null }));
const reassertMfaAction = vi.fn(async () => true);
vi.mock('../src/app/actions/control-actions', () => ({
  updateTenantStatusAction: (...args: Parameters<typeof updateTenantStatusAction>) => updateTenantStatusAction(...args),
  reassertMfaAction: (...args: Parameters<typeof reassertMfaAction>) => reassertMfaAction(...args),
}));

import { TenantStatusControl } from '../src/app/control/tenancy/tenants/tenant-forms';

describe('the Control journey: tenant suspension with MFA re-assertion, keyboard only', () => {
  it('types the tenant id to confirm, then the MFA code, both via the keyboard alone', async () => {
    const user = userEvent.setup();
    const onDone = vi.fn();
    render(
      <MfaReassertionProvider>
        <TenantStatusControl
          tenantId="acme-tenant"
          currentStatus="active"
          affectedInFlightNote="Nenhum item em andamento."
          onDone={onDone}
        />
      </MfaReassertionProvider>,
    );

    // DestructiveConfirm's type-to-confirm field carries no aria-label —
    // only a <label htmlFor> whose text is "<objectName> Digite para
    // confirmar" — {exact: false} matches the fixed suffix regardless of
    // the object name.
    const typeToConfirm = screen.getByLabelText(translate('form.typeToConfirm'), { exact: false });
    typeToConfirm.focus();
    await user.keyboard('acme-tenant');

    const suspendButton = screen.getByRole('button', { name: translate('controlTenants.suspend') });
    expect(suspendButton).not.toBeDisabled();
    await user.tab();
    expect(suspendButton).toHaveFocus();
    await user.keyboard('{Enter}');

    // The MFA dialog opens; Overlay's own singleFieldForm effect focuses the
    // one field automatically (P18.16) — no Tab needed to reach it.
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    const codeField = screen.getByLabelText(translate('sensitiveAction.mfaCodeLabel'));
    expect(codeField).toHaveFocus();
    await user.keyboard('123456');

    const confirmButton = screen.getByRole('button', { name: translate('common.confirm') });
    for (let i = 0; i < 5 && document.activeElement !== confirmButton; i++) await user.tab();
    expect(confirmButton).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(reassertMfaAction).toHaveBeenCalledWith('123456');
    await vi.waitFor(() => expect(updateTenantStatusAction).toHaveBeenCalled());
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());

    // Focus return (P24.02 AC-2): the dialog is gone and the invoking
    // element (the suspend button) has focus back.
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(suspendButton).toHaveFocus();
  });
});
