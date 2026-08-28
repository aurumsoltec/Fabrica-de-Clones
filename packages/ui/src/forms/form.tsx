'use client';

import { useCallback, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { ErrorCode, ValidationIssue } from '@vyra/contracts';
import { RESOLVES_TO_EXISTING, presentError, type ErrorPresentation } from './error-map';
import { translate } from '../i18n/strings';

/**
 * Form system — §13.3, §13.4 (P18.09).
 *
 * The validation timing here is the whole point: an error that appears while
 * the user is still typing is telling them they are wrong before they have
 * finished being right.
 */

export interface FieldError {
  /** JSON Pointer, matching packages/contracts `ValidationIssue`. */
  pointer: string;
  reason: string;
}

export interface FormState {
  /** Fields that have been blurred at least once. */
  touched: ReadonlySet<string>;
  fieldErrors: readonly FieldError[];
  formError: ErrorPresentation | null;
  submitted: boolean;
}

export interface UseFormOptions {
  /** §13.4 — required on any form creating a billable or external effect. */
  idempotencyKey?: string;
  onSubmit: (context: { idempotencyKey?: string }) => Promise<
    | { ok: true }
    | { ok: false; code: ErrorCode; issues?: ValidationIssue[]; existingId?: string }
  >;
  /** Called when idempotency_key_reuse resolves to an existing object. */
  onResolveExisting?: (id: string) => void;
}

export function useVyraForm({ idempotencyKey, onSubmit, onResolveExisting }: UseFormOptions) {
  const [state, setState] = useState<FormState>({
    touched: new Set(), fieldErrors: [], formError: null, submitted: false,
  });
  // §13.4 — a retry reuses the same key, so it never double-creates.
  const keyRef = useRef(idempotencyKey);
  const formRef = useRef<HTMLFormElement>(null);

  /** §13.3 — validation never fires before a field's first blur. */
  const shouldShowFieldError = useCallback(
    (pointer: string) => state.submitted || state.touched.has(pointer),
    [state.submitted, state.touched],
  );

  const blur = useCallback((pointer: string) => {
    setState((s) => ({ ...s, touched: new Set([...s.touched, pointer]) }));
  }, []);

  /** After first blur, live re-validation clears the error. */
  const clearFieldError = useCallback((pointer: string) => {
    setState((s) => ({ ...s, fieldErrors: s.fieldErrors.filter((e) => e.pointer !== pointer) }));
  }, []);

  const submit = useCallback(async (event?: FormEvent) => {
    event?.preventDefault();
    setState((s) => ({ ...s, submitted: true, formError: null }));

    const result = await onSubmit({ idempotencyKey: keyRef.current });
    if (result.ok) {
      setState((s) => ({ ...s, fieldErrors: [], formError: null }));
      return;
    }

    // §13.4 — a reused key resolves to the existing object, not an error.
    if (RESOLVES_TO_EXISTING.includes(result.code) && result.existingId) {
      onResolveExisting?.(result.existingId);
      setState((s) => ({ ...s, fieldErrors: [], formError: null }));
      return;
    }

    const presentation = presentError(result.code);
    const fieldErrors = (result.issues ?? []).map((i) => ({ pointer: i.pointer, reason: i.reason }));
    setState((s) => ({ ...s, fieldErrors, formError: presentation }));

    // §13.3 / WCAG 3.3.1 — focus moves to the first invalid field.
    if (fieldErrors.length > 0 && formRef.current) {
      const first = fieldErrors[0]!;
      const target = formRef.current.querySelector<HTMLElement>(
        `[data-pointer="${CSS.escape(first.pointer)}"]`,
      );
      target?.focus();
    }
    return;
  }, [onSubmit, onResolveExisting]);

  return { state, formRef, blur, clearFieldError, shouldShowFieldError, submit, idempotencyKey: keyRef.current };
}

export interface ErrorSummaryProps {
  errors: readonly FieldError[];
  labels: Readonly<Record<string, string>>;
  onFocusField?: (pointer: string) => void;
}

/** §13.3 — an alert summary listing each error as a link to its field. */
export function ErrorSummary({ errors, labels, onFocusField }: ErrorSummaryProps) {
  if (errors.length === 0) return null;
  return (
    <div role="alert" className="vyra-error-summary" data-error-count={errors.length}>
      <p className="vyra-type-heading-sm">{translate('form.invalid')}</p>
      <ul>
        {errors.map((error) => (
          <li key={error.pointer}>
            <a
              href={`#${error.pointer.replace(/\//g, '')}`}
              onClick={(event) => { event.preventDefault(); onFocusField?.(error.pointer); }}
            >
              {labels[error.pointer] ?? error.pointer}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface FormErrorProps {
  presentation: ErrorPresentation;
  correlationId?: string;
}

/**
 * §13.3 — the form-scoped error block.
 *
 * Renders the VYRA sentence, the next action, a mono-sm code chip and a
 * copyable correlation id. The server's `detail` is deliberately not a prop:
 * it cannot be rendered because it cannot be passed in.
 */
export function FormError({ presentation, correlationId }: FormErrorProps) {
  return (
    <div role="alert" className="vyra-form-error" data-code={presentation.code}>
      <p className="vyra-type-body-md">{presentation.message}</p>
      <p className="vyra-type-body-sm">{presentation.nextAction}</p>
      <code className="vyra-type-mono-sm" data-code-chip>{presentation.code}</code>
      {correlationId !== undefined && (
        <button
          type="button"
          className="vyra-copy-correlation vyra-type-mono-sm"
          data-correlation-id={correlationId}
          onClick={() => navigator.clipboard?.writeText(correlationId)}
        >
          {correlationId}
        </button>
      )}
    </div>
  );
}

export interface DestructiveConfirmProps {
  /** The exact object name the user must type. */
  objectName: string;
  /** §13.5 — the consequence, as a sentence, directly above the control. */
  consequence: string;
  confirmLabel: string;
  onConfirm: () => void;
  children?: ReactNode;
}

/** §13.5 — the destructive-form pattern. */
export function DestructiveConfirm({
  objectName, consequence, confirmLabel, onConfirm,
}: DestructiveConfirmProps) {
  const [typed, setTyped] = useState('');
  const matches = typed === objectName;

  return (
    <div className="vyra-destructive-confirm" data-destructive="true">
      {/* Directly above the control, never in a tooltip. */}
      <p className="vyra-type-body-md" data-consequence>{consequence}</p>
      <label htmlFor="vyra-destructive-input" className="vyra-type-label-md">
        <strong>{objectName}</strong> {translate('form.typeToConfirm')}
      </label>
      <input
        id="vyra-destructive-input"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        className="vyra-input"
        autoComplete="off"
      />
      <button
        type="button"
        className="vyra-button vyra-button-destructive"
        data-variant="destructive"
        disabled={!matches}
        onClick={onConfirm}
      >
        {confirmLabel}
      </button>
    </div>
  );
}
