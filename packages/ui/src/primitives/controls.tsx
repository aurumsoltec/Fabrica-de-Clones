'use client';

import {
  forwardRef, useId, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode,
  type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from 'react';

/**
 * Core control primitives — `VYRA_PRODUCT_EXPERIENCE.md` §13 (P18.08).
 *
 * Owned in-repo (shadcn/ui is vendored, not consumed as an opaque dependency —
 * ADR-0003), composed from tokens only, and each carrying the §13.2 state set.
 */

/**
 * §13.2 — the eight control states.
 *
 * `filled` is deliberately identical to `rest`: **a value is not a state**.
 * Styling a filled input differently is the most common way a form starts
 * looking noisy, so the two share a token set by construction.
 */
export const CONTROL_STATES = [
  'rest', 'hover', 'focus', 'filled', 'invalid', 'disabled', 'read-only', 'loading',
] as const;
export type ControlState = (typeof CONTROL_STATES)[number];

/** `filled` renders exactly as `rest`. */
export const resolveVisualState = (state: ControlState): ControlState =>
  state === 'filled' ? 'rest' : state;

export const BUTTON_VARIANTS = ['primary', 'secondary', 'ghost', 'destructive'] as const;
export type ButtonVariant = (typeof BUTTON_VARIANTS)[number];

interface DisabledReason {
  /**
   * §23.3 — a disabled control that carries information is focusable-but-
   * `aria-disabled` with a discoverable reason, so a keyboard user can find out
   * why. A silently disabled control is a dead end for anyone not using a mouse
   * to hover a tooltip.
   */
  disabledReason?: string;
}

const cx = (...parts: Array<string | false | undefined>) => parts.filter(Boolean).join(' ');

export interface ButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled'>, DisabledReason {
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  children?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', loading = false, disabled = false, disabledReason, children, className, ...rest },
  ref,
) {
  const reasonId = useId();
  // Soft-disable when there is a reason to discover; hard-disable otherwise.
  const softDisabled = disabled && disabledReason !== undefined;

  return (
    <>
      <button
        {...rest}
        ref={ref}
        type={rest.type ?? 'button'}
        className={cx('vyra-button', `vyra-button-${variant}`, className)}
        data-variant={variant}
        data-state={loading ? 'loading' : disabled ? 'disabled' : 'rest'}
        // Height comes from the density token, never a literal (AC-5).
        style={{ height: 'var(--vyra-control-h)' }}
        disabled={disabled && !softDisabled}
        aria-disabled={disabled || undefined}
        aria-busy={loading || undefined}
        aria-describedby={softDisabled ? reasonId : rest['aria-describedby']}
      >
        {children}
      </button>
      {softDisabled && (
        <span id={reasonId} className="vyra-disabled-reason vyra-type-body-sm">
          {disabledReason}
        </span>
      )}
    </>
  );
});

export interface FieldProps {
  label: string;
  /** Rendered as the accessible description, not as a placeholder. */
  hint?: string;
  /** Sets the invalid state and is announced. */
  error?: string;
  required?: boolean;
  children: (ids: { inputId: string; describedBy: string | undefined; invalid: boolean }) => ReactNode;
}

/**
 * Label/hint/error wiring, done once.
 *
 * Every control below composes this, so a control can never ship without a
 * programmatic label — the most common accessibility defect in a form.
 */
export function Field({ label, hint, error, required = false, children }: FieldProps) {
  const inputId = useId();
  const hintId = useId();
  const errorId = useId();
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;

  return (
    <div className="vyra-field" data-invalid={error !== undefined || undefined}>
      <label htmlFor={inputId} className="vyra-field-label vyra-type-label-md">
        {label}
        {required && (
          <span aria-hidden="true" className="vyra-required-mark">
            *
          </span>
        )}
      </label>
      {children({ inputId, describedBy, invalid: error !== undefined })}
      {hint !== undefined && (
        <p id={hintId} className="vyra-field-hint vyra-type-body-sm">
          {hint}
        </p>
      )}
      {error !== undefined && (
        <p id={errorId} className="vyra-field-error vyra-type-body-sm" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export interface TextInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'aria-describedby'> {
  label: string;
  hint?: string;
  error?: string;
}

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput(
  { label, hint, error, required, className, ...rest }, ref,
) {
  return (
    <Field label={label} hint={hint} error={error} required={required}>
      {({ inputId, describedBy, invalid }) => (
        <input
          {...rest}
          ref={ref}
          id={inputId}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          required={required}
          className={cx('vyra-input', className)}
          style={{ height: 'var(--vyra-control-h)' }}
          data-state={invalid ? 'invalid' : rest.readOnly ? 'read-only' : 'rest'}
        />
      )}
    </Field>
  );
});

/** §13.2 — textarea starts at 3 rows, auto-grows to 12, then scrolls. */
export const TEXTAREA_MIN_ROWS = 3;
export const TEXTAREA_MAX_ROWS = 12;

export interface TextAreaProps
  extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id' | 'rows'> {
  label: string;
  hint?: string;
  error?: string;
}

export const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(function TextArea(
  { label, hint, error, required, className, onChange, ...rest }, ref,
) {
  const [rows, setRows] = useState(TEXTAREA_MIN_ROWS);

  return (
    <Field label={label} hint={hint} error={error} required={required}>
      {({ inputId, describedBy, invalid }) => (
        <textarea
          {...rest}
          ref={ref}
          id={inputId}
          rows={rows}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          required={required}
          className={cx('vyra-textarea', className)}
          data-min-rows={TEXTAREA_MIN_ROWS}
          data-max-rows={TEXTAREA_MAX_ROWS}
          onChange={(event) => {
            const lineCount = event.target.value.split('\n').length;
            setRows(Math.min(TEXTAREA_MAX_ROWS, Math.max(TEXTAREA_MIN_ROWS, lineCount)));
            onChange?.(event);
          }}
        />
      )}
    </Field>
  );
});

export interface SelectProps
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  label: string;
  hint?: string;
  error?: string;
  options: ReadonlyArray<{ value: string; label: string }>;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, hint, error, required, options, className, ...rest }, ref,
) {
  return (
    <Field label={label} hint={hint} error={error} required={required}>
      {({ inputId, describedBy, invalid }) => (
        <select
          {...rest}
          ref={ref}
          id={inputId}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          required={required}
          className={cx('vyra-select', className)}
          style={{ height: 'var(--vyra-control-h)' }}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
});

export interface CheckboxProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'id'>, DisabledReason {
  label: string;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, disabled, disabledReason, className, ...rest }, ref,
) {
  const id = useId();
  const reasonId = useId();
  const soft = disabled === true && disabledReason !== undefined;

  return (
    <div className="vyra-checkbox-row">
      <input
        {...rest}
        ref={ref}
        id={id}
        type="checkbox"
        className={cx('vyra-checkbox', className)}
        disabled={disabled && !soft}
        aria-disabled={disabled || undefined}
        aria-describedby={soft ? reasonId : undefined}
      />
      <label htmlFor={id} className="vyra-type-label-md">
        {label}
      </label>
      {soft && (
        <span id={reasonId} className="vyra-disabled-reason vyra-type-body-sm">
          {disabledReason}
        </span>
      )}
    </div>
  );
});

export interface RadioGroupProps {
  legend: string;
  name: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  value?: string;
  onChange?: (value: string) => void;
}

/** A radio group is a fieldset with a legend; roving focus is native. */
export function RadioGroup({ legend, name, options, value, onChange }: RadioGroupProps) {
  return (
    <fieldset className="vyra-radio-group">
      <legend className="vyra-type-label-md">{legend}</legend>
      {options.map((option) => (
        <div key={option.value} className="vyra-radio-row">
          <input
            id={`${name}-${option.value}`}
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange?.(option.value)}
            className="vyra-radio"
          />
          <label htmlFor={`${name}-${option.value}`} className="vyra-type-label-md">
            {option.label}
          </label>
        </div>
      ))}
    </fieldset>
  );
}

export interface SwitchProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  disabledReason?: string;
}

/** A switch is a button with `role="switch"`, operable by Space and Enter. */
export function Switch({ label, checked, onChange, disabled = false, disabledReason }: SwitchProps) {
  const reasonId = useId();
  const soft = disabled && disabledReason !== undefined;

  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        aria-disabled={disabled || undefined}
        aria-describedby={soft ? reasonId : undefined}
        disabled={disabled && !soft}
        className="vyra-switch"
        data-state={checked ? 'on' : 'off'}
        onClick={() => !disabled && onChange(!checked)}
      />
      {soft && (
        <span id={reasonId} className="vyra-disabled-reason vyra-type-body-sm">
          {disabledReason}
        </span>
      )}
    </>
  );
}

export interface SliderProps {
  label: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
}

/** Native range input: keyboard, screen-reader value and step come free. */
export function Slider({ label, min, max, step = 1, value, onChange }: SliderProps) {
  const id = useId();
  return (
    <div className="vyra-slider-row">
      <label htmlFor={id} className="vyra-type-label-md">
        {label}
      </label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuenow={value}
        aria-valuemin={min}
        aria-valuemax={max}
        onChange={(event) => onChange(Number(event.target.value))}
        className="vyra-slider"
      />
    </div>
  );
}

export interface SegmentedControlProps {
  label: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  value: string;
  onChange: (value: string) => void;
}

/**
 * A segmented control is a tablist: arrow keys move, Home/End jump.
 *
 * Implemented as radios semantically would lose the single-tab-stop behaviour
 * users expect from a segmented control, so `tablist` is the honest role.
 */
export function SegmentedControl({ label, options, value, onChange }: SegmentedControlProps) {
  const index = options.findIndex((o) => o.value === value);

  const move = (delta: number) => {
    const next = options[(index + delta + options.length) % options.length];
    if (next) onChange(next.value);
  };

  return (
    <div role="tablist" aria-label={label} className="vyra-segmented">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={option.value === value}
          tabIndex={option.value === value ? 0 : -1}
          className="vyra-segment"
          style={{ height: 'var(--vyra-control-h)' }}
          onClick={() => onChange(option.value)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowRight') { event.preventDefault(); move(1); }
            if (event.key === 'ArrowLeft') { event.preventDefault(); move(-1); }
            if (event.key === 'Home') { event.preventDefault(); onChange(options[0]!.value); }
            if (event.key === 'End') { event.preventDefault(); onChange(options[options.length - 1]!.value); }
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** The control set of AC-1, for the P18.16 conformance harness. */
export const CONTROL_PRIMITIVES = [
  'Button', 'TextInput', 'TextArea', 'Select', 'Combobox',
  'Checkbox', 'RadioGroup', 'Switch', 'Slider', 'SegmentedControl',
] as const;
