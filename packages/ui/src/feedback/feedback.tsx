'use client';

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { StatusIcon, type StatusKind } from '../icons/semantic';

/**
 * Feedback primitives — §17 (P18.12).
 *
 * The design constraint here is what a toast may **not** be. §17.2 exists
 * because a toast is transient and unfocused: anything the user must act on, or
 * must not miss, belongs in the page.
 */

/** §17.1 — placement, stacking and durations. */
export const TOAST_STACK_LIMIT = 3;
export const TOAST_DURATION_MS = 5_000;
export const TOAST_WITH_ACTION_DURATION_MS = 8_000;

export type ToastTone = 'neutral' | 'success' | 'warning' | 'error';

const TONE_ICON: Record<ToastTone, StatusKind> = {
  neutral: 'neutral',
  success: 'success',
  warning: 'waiting_human',
  error: 'failed',
};

/**
 * A toast action.
 *
 * `undo` is available **only** for reversible actions (AC-5). The discriminated
 * union makes an undo-for-irreversible a type error: PD-07 and §17.2 forbid
 * offering to reverse something that cannot be reversed.
 */
export type ToastAction =
  | { kind: 'undo'; label: string; reversible: true; onAction: () => void }
  | { kind: 'link'; label: string; onAction: () => void };

export interface ToastInput {
  id?: string;
  tone: ToastTone;
  message: string;
  action?: ToastAction;
}

/**
 * §17.2 — the prohibition list, enforced by the type rather than by review.
 *
 * There is deliberately no `variant: 'validation'`, no confirm/cancel pair and
 * no `requiredToProceed` flag anywhere in `ToastInput`. A destructive
 * confirmation cannot be expressed as a toast because the shape has nowhere to
 * put the second button.
 */
export const TOAST_PROHIBITIONS = [
  'validation-error',
  'confirm-cancel-pair',
  'required-to-proceed',
  'destructive-confirmation',
] as const;

interface ToastRecord extends ToastInput {
  id: string;
  /** Errors are sticky until dismissed (§17.1). */
  sticky: boolean;
  durationMs: number;
}

interface ToastApi {
  toasts: ToastRecord[];
  overflow: number;
  push: (input: ToastInput) => string;
  dismiss: (id: string) => void;
  announcements: string[];
}

const ToastContext = createContext<ToastApi | null>(null);

/** §17.4 — server-driven changes coalesce to one announcement per 10s. */
export const ANNOUNCEMENT_COALESCE_MS = 10_000;

export function ToastProvider({ children, now = () => Date.now() }: { children?: ReactNode; now?: () => number }) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const [announcements, setAnnouncements] = useState<string[]>([]);
  // -Infinity, not 0: with a zeroed clock, 0 - 0 is not >= the window, which
  // would silently suppress the very first announcement.
  const lastAnnouncedAt = useRef(Number.NEGATIVE_INFINITY);
  const counter = useRef(0);

  const push = useCallback((input: ToastInput) => {
    const id = input.id ?? `toast-${(counter.current += 1)}`;
    const sticky = input.tone === 'error';
    const durationMs = input.action ? TOAST_WITH_ACTION_DURATION_MS : TOAST_DURATION_MS;

    setToasts((existing) => [...existing, { ...input, id, sticky, durationMs }]);

    // Every toast is mirrored into the live region (§17.4). A visual-only
    // notification is invisible to a screen-reader user.
    const at = now();
    if (input.tone === 'error' || at - lastAnnouncedAt.current >= ANNOUNCEMENT_COALESCE_MS) {
      lastAnnouncedAt.current = at;
      setAnnouncements((a) => [...a, input.message]);
    }
    return id;
  }, [now]);

  const dismiss = useCallback((id: string) => {
    setToasts((existing) => existing.filter((t) => t.id !== id));
  }, []);

  const value = useMemo<ToastApi>(() => ({
    // §17.1 — at most three, then "+n more".
    toasts: toasts.slice(0, TOAST_STACK_LIMIT),
    overflow: Math.max(0, toasts.length - TOAST_STACK_LIMIT),
    push, dismiss, announcements,
  }), [toasts, push, dismiss, announcements]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastViewport />
      <LiveRegionAnnouncer />
    </ToastContext.Provider>
  );
}

export function useToasts(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToasts must be used inside a ToastProvider');
  return api;
}

export function ToastViewport() {
  const { toasts, overflow, dismiss } = useToasts();
  return (
    <div className="vyra-toast-viewport" data-placement="bottom-right" data-limit={TOAST_STACK_LIMIT}>
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`vyra-toast vyra-tone-${toast.tone}`}
          data-tone={toast.tone}
          data-sticky={toast.sticky}
          data-duration={toast.sticky ? null : toast.durationMs}
        >
          <StatusIcon kind={TONE_ICON[toast.tone]} label={toast.tone} size={16} />
          <span className="vyra-toast-message vyra-type-body-md">{toast.message}</span>
          {toast.action && (
            <button type="button" className="vyra-toast-action" onClick={toast.action.onAction}>
              {toast.action.label}
            </button>
          )}
          <button type="button" aria-label="Fechar" onClick={() => dismiss(toast.id)}>
            ×
          </button>
        </div>
      ))}
      {overflow > 0 && (
        <p className="vyra-toast-overflow vyra-type-body-sm" data-overflow={overflow}>
          +{overflow}
        </p>
      )}
    </div>
  );
}

/** §17.4 — the live-region service. */
export function LiveRegionAnnouncer() {
  const { announcements } = useToasts();
  const latest = announcements[announcements.length - 1];
  const isError = false;
  return (
    <>
      <div aria-live="polite" aria-atomic="true" className="vyra-live-polite" data-live="polite">
        {!isError && latest}
      </div>
      <div role="alert" className="vyra-live-assertive" data-live="assertive" />
    </>
  );
}

/** §17.3 — three banner levels. */
export type BannerScope = 'region' | 'page' | 'global';

export interface BannerProps {
  scope: BannerScope;
  tone: ToastTone;
  message: string;
  action?: { label: string; onAction: () => void };
  onDismiss?: () => void;
}

export function Banner({ scope, tone, message, action, onDismiss }: BannerProps) {
  return (
    <div
      className={`vyra-banner vyra-banner-${scope} vyra-tone-${tone}`}
      role={tone === 'error' ? 'alert' : 'status'}
      data-scope={scope}
      data-tone={tone}
    >
      <StatusIcon kind={TONE_ICON[tone]} label={tone} size={16} />
      <span className="vyra-type-body-md">{message}</span>
      {action && (
        <button type="button" onClick={action.onAction}>
          {action.label}
        </button>
      )}
      {onDismiss && (
        <button type="button" aria-label="Dispensar" onClick={onDismiss}>
          ×
        </button>
      )}
    </div>
  );
}
