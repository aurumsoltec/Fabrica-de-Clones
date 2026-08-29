'use client';

import { SensitiveActionButton, type SensitiveActionId } from '@vyra/ui';
import { reassertMfaAction } from '../app/actions/control-actions';

/**
 * P23.01 — `apps/web`'s one binding of `@vyra/ui`'s `SensitiveActionButton`
 * to the real `POST /auth/mfa/challenge` server action, so every Control
 * screen wires the same real verification rather than each re-implementing
 * (or, worse, stubbing) `verifyCode`.
 */
export interface ControlSensitiveActionProps {
  action: SensitiveActionId;
  actorLabel: string;
  label: string;
  variant?: 'primary' | 'secondary' | 'destructive';
  disabled?: boolean;
  onConfirmed: () => void | Promise<void>;
}

export function ControlSensitiveAction({
  action, actorLabel, label, variant, disabled, onConfirmed,
}: ControlSensitiveActionProps) {
  return (
    <SensitiveActionButton
      action={action}
      actorLabel={actorLabel}
      label={label}
      variant={variant}
      disabled={disabled}
      verifyCode={reassertMfaAction}
      onConfirmed={onConfirmed}
    />
  );
}
