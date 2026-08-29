'use client';

import { useState } from 'react';
import { DestructiveConfirm, MfaCodePrompt, useMfaReassertion } from '@vyra/ui';
import { reassertMfaAction } from '../app/actions/control-actions';

/**
 * P23.03/P23.05/P23.06/P23.07 — the general "dangerous Control action"
 * composition: `DestructiveConfirm` (P18.09 — type-object-name, consequence
 * stated directly above the control) followed by the same real MFA
 * re-assertion `SensitiveActionButton` uses, for actions the individual
 * story ACs call out as MFA-gated even though `apps/api` does not itself
 * mark the underlying route `requireMfa: true` (tenant suspension, plan/
 * entitlement changes, usage adjustments, revenue changes) — see
 * `packages/ui/src/shell/sensitive-actions.ts`'s header comment for why
 * those stay out of the strict, cross-checked `SENSITIVE_ACTIONS` registry.
 * The verification itself is never faked: `verifyCode` is always the real
 * `POST /auth/mfa/challenge` call.
 */
export interface ControlDangerousActionProps {
  objectName: string;
  consequence: string;
  confirmLabel: string;
  onConfirm: () => void | Promise<void>;
}

export function ControlDangerousAction({
  objectName, consequence, confirmLabel, onConfirm,
}: ControlDangerousActionProps) {
  const { withinWindow, assert } = useMfaReassertion();
  const [mfaOpen, setMfaOpen] = useState(false);

  const handleTypedConfirm = async () => {
    if (withinWindow) {
      await onConfirm();
      return;
    }
    setMfaOpen(true);
  };

  return (
    <>
      <DestructiveConfirm
        objectName={objectName}
        consequence={consequence}
        confirmLabel={confirmLabel}
        onConfirm={() => void handleTypedConfirm()}
      />
      <MfaCodePrompt
        open={mfaOpen}
        onClose={() => setMfaOpen(false)}
        verifyCode={reassertMfaAction}
        destructive
        onVerified={async () => {
          assert();
          await onConfirm();
        }}
      />
    </>
  );
}
