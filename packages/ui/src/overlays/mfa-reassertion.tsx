'use client';

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { Button, TextInput } from '../primitives/controls';
import { translate } from '../i18n/strings';
import { Overlay } from './overlay';
import {
  MFA_REASSERTION_WINDOW_SECONDS, sensitiveAction, type SensitiveActionId,
} from '../shell/sensitive-actions';

/**
 * MFA re-assertion — P23.01 (RISK-11).
 *
 * `RISK-11`'s accepted mitigation is "MFA re-assertion plus audit plus
 * alarms"; the real server-side check is `POST /auth/mfa/challenge`
 * (`apps/api`'s `MfaService.challenge` — a fresh TOTP step, replay-guarded by
 * `mfaLastUsedStep`) — the same route login's own step-up challenge uses.
 * `apps/web`'s existing `control-actions.ts` already documented why a
 * client-only "re-enter your code" prompt with nothing server-side to verify
 * it against would be a fabricated control: this component never does that.
 * `verifyCode` is required to call that real route; a caller supplying a
 * stub that always resolves `true` is a caller bug this component cannot
 * prevent, but it can and does refuse to render a re-assertion UI with no
 * verification callback at all (see the props — there is no "skip
 * verification" mode).
 */

interface MfaReassertionContextValue {
  lastAssertedAtMs: number | null;
  assert: () => void;
  windowSeconds: number;
}

const MfaReassertionContext = createContext<MfaReassertionContextValue | null>(null);

export interface MfaReassertionProviderProps {
  windowSeconds?: number;
  children?: ReactNode;
}

/**
 * AC-3 — the re-assertion window is configuration (`MFA_REASSERTION_WINDOW_
 * SECONDS`), never a hard-coded constant repeated at each call site; a
 * caller may still override it (tests do, with a short window).
 */
export function MfaReassertionProvider({
  windowSeconds = MFA_REASSERTION_WINDOW_SECONDS,
  children,
}: MfaReassertionProviderProps) {
  const [lastAssertedAtMs, setLastAssertedAtMs] = useState<number | null>(null);
  const value = useMemo<MfaReassertionContextValue>(
    () => ({ lastAssertedAtMs, assert: () => setLastAssertedAtMs(Date.now()), windowSeconds }),
    [lastAssertedAtMs, windowSeconds],
  );
  return <MfaReassertionContext.Provider value={value}>{children}</MfaReassertionContext.Provider>;
}

function useMfaReassertionWindow(now: () => number) {
  const ctx = useContext(MfaReassertionContext);
  if (!ctx) {
    throw new Error(
      'MfaReassertionProvider is missing from the tree — every Control route renders it once at the layout root (P23.01 AC-3).',
    );
  }
  const withinWindow =
    ctx.lastAssertedAtMs !== null && (now() - ctx.lastAssertedAtMs) / 1000 < ctx.windowSeconds;
  return { withinWindow, assert: ctx.assert };
}

/**
 * The general re-assertion window, shared by `SensitiveActionButton` (the
 * backend-derived `SENSITIVE_ACTIONS` set) and `MfaGatedConfirm` below —
 * every other Control screen's dangerous action (tenant suspension, a plan's
 * entitlement change) that composes `DestructiveConfirm` (P18.09) with the
 * *same real* `POST /auth/mfa/challenge` re-assertion, without being added
 * to the strict, cross-checked `SENSITIVE_ACTIONS` registry that only names
 * routes the backend itself declares `requireMfa: true` for.
 */
export function useMfaReassertion(now: () => number = () => Date.now()) {
  return useMfaReassertionWindow(now);
}

export type MfaVerify = (code: string) => Promise<boolean>;

export interface MfaCodePromptProps {
  open: boolean;
  onClose: () => void;
  onVerified: () => void | Promise<void>;
  verifyCode: MfaVerify;
  destructive?: boolean;
}

/** The re-usable "enter your MFA code" dialog, independent of any fixed action id. */
export function MfaCodePrompt({ open, onClose, onVerified, verifyCode, destructive = false }: MfaCodePromptProps) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const close = () => {
    onClose();
    setCode('');
    setError(null);
    setPending(false);
  };

  const submit = async () => {
    setPending(true);
    setError(null);
    try {
      const ok = await verifyCode(code);
      if (!ok) {
        setError(translate('sensitiveAction.invalidCode'));
        setPending(false);
        return;
      }
      await onVerified();
      close();
    } catch {
      setError(translate('sensitiveAction.invalidCode'));
      setPending(false);
    }
  };

  return (
    <Overlay
      kind="dialog"
      open={open}
      onClose={close}
      title={translate('sensitiveAction.mfaTitle')}
      singleFieldForm
      destructive={destructive}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={close}>{translate('common.cancel')}</Button>
          <Button type="button" variant={destructive ? 'destructive' : 'primary'} onClick={submit} loading={pending}>
            {translate('common.confirm')}
          </Button>
        </>
      }
    >
      <p className="vyra-type-body-sm">{translate('sensitiveAction.mfaBody')}</p>
      <TextInput
        label={translate('sensitiveAction.mfaCodeLabel')}
        value={code}
        onChange={(event) => setCode(event.target.value)}
        inputMode="numeric"
        autoComplete="one-time-code"
        error={error ?? undefined}
      />
    </Overlay>
  );
}

export interface SensitiveActionButtonProps {
  /** Must be one of `SENSITIVE_ACTIONS` (P23.01 AC-2) — an id outside that set is a type error, not a runtime guess. */
  action: SensitiveActionId;
  /** AC-4 — "by whom": the acting operator's own identity, named in the notice before the act. */
  actorLabel: string;
  label: string;
  variant?: 'primary' | 'secondary' | 'destructive';
  disabled?: boolean;
  /** The real `POST /auth/mfa/challenge` call (a server action in `apps/web`) — see the file header. */
  verifyCode: MfaVerify;
  onConfirmed: () => void | Promise<void>;
  now?: () => number;
}

/**
 * AC-1/AC-2/AC-4 — every render of this button carries its own audit notice
 * and MFA gate; there is no bypass path. AC-3 — a code re-entry is skipped
 * only when a prior assertion is still within the window, but the audit
 * notice and explicit confirmation are shown **every time**, matching AC-4's
 * "before — not afterwards" literally: the notice is what the operator sees
 * first, always.
 */
export function SensitiveActionButton({
  action: actionId, actorLabel, label, variant = 'destructive', disabled = false,
  verifyCode, onConfirmed, now = () => Date.now(),
}: SensitiveActionButtonProps) {
  const action = sensitiveAction(actionId);
  const { withinWindow, assert } = useMfaReassertionWindow(now);
  const [stage, setStage] = useState<'idle' | 'notice' | 'mfa'>('idle');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const close = () => {
    setStage('idle');
    setCode('');
    setError(null);
    setPending(false);
  };

  const proceedFromNotice = async () => {
    if (withinWindow) {
      close();
      await onConfirmed();
      return;
    }
    setStage('mfa');
  };

  const submitCode = async () => {
    setPending(true);
    setError(null);
    try {
      const ok = await verifyCode(code);
      if (!ok) {
        setError(translate('sensitiveAction.invalidCode'));
        setPending(false);
        return;
      }
      assert();
      close();
      await onConfirmed();
    } catch {
      setError(translate('sensitiveAction.invalidCode'));
      setPending(false);
    }
  };

  return (
    <>
      <Button type="button" variant={variant} onClick={() => setStage('notice')} disabled={disabled}>
        {label}
      </Button>

      <Overlay
        kind="dialog"
        open={stage === 'notice'}
        onClose={close}
        title={translate(action.labelKey)}
        destructive={variant === 'destructive'}
        footer={
          <>
            <Button type="button" variant="ghost" onClick={close}>{translate('common.cancel')}</Button>
            <Button type="button" variant={variant} onClick={proceedFromNotice}>{translate('common.confirm')}</Button>
          </>
        }
      >
        {/* AC-4 — the audit notice: recorded, and by whom, stated before the act. */}
        <p className="vyra-type-body-md" data-audit-notice="true">
          {translate(action.noticeKey, undefined, { actor: actorLabel })}
        </p>
      </Overlay>

      <Overlay
        kind="dialog"
        open={stage === 'mfa'}
        onClose={close}
        title={translate('sensitiveAction.mfaTitle')}
        singleFieldForm
        destructive={variant === 'destructive'}
        footer={
          <>
            <Button type="button" variant="ghost" onClick={close}>{translate('common.cancel')}</Button>
            <Button type="button" variant={variant} onClick={submitCode} loading={pending}>
              {translate('common.confirm')}
            </Button>
          </>
        }
      >
        <p className="vyra-type-body-sm">{translate('sensitiveAction.mfaBody')}</p>
        <TextInput
          label={translate('sensitiveAction.mfaCodeLabel')}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          inputMode="numeric"
          autoComplete="one-time-code"
          error={error ?? undefined}
        />
      </Overlay>
    </>
  );
}
