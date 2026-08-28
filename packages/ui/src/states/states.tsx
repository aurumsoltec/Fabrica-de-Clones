'use client';

import { useEffect, useState, type ReactNode } from 'react';
import type { ErrorCode } from '@vyra/contracts';
import { presentError, type ErrorPresentation } from '../forms/error-map';
import { prefersReducedMotion } from '../motion/motion';
import { translate } from '../i18n/strings';

/**
 * Loading, empty, error and denied — §18, §19, §20 (P18.14).
 *
 * These are first-class primitives rather than afterthoughts because they are
 * what a user actually sees when something is slow, new or broken — which is
 * most of the moments that decide whether a product feels finished.
 */

// ── §18 Loading ────────────────────────────────────────────────────────────

/** §18.1 — the sanctioned loading treatments. There is no full-page spinner. */
export const LOADING_TREATMENTS = ['skeleton', 'inline-spinner', 'determinate', 'live-chip'] as const;
export type LoadingTreatment = (typeof LOADING_TREATMENTS)[number];

/** §18.1 — inline spinners only inside buttons and ≤ 24px slots. */
export const INLINE_SPINNER_MAX_PX = 24;

/** §18.2 — skeleton timing. */
export const SKELETON_MIN_MS = 200;
export const SKELETON_MAX_MS = 8_000;

export interface SkeletonProps {
  /**
   * The same layout primitive the loaded content uses.
   *
   * AC-1 — the skeleton is composed from the same primitives as real content,
   * so its geometry cannot drift from what replaces it. A hand-drawn skeleton
   * always ends up a different height, which is what makes content jump.
   */
  children: ReactNode;
  loading: boolean;
  onTimeout?: () => void;
  now?: () => number;
}

export function Skeleton({ children, loading, onTimeout }: SkeletonProps) {
  const [timedOut, setTimedOut] = useState(false);
  const reduced = prefersReducedMotion();

  useEffect(() => {
    if (!loading) return undefined;
    const timer = setTimeout(() => {
      setTimedOut(true);
      onTimeout?.();
    }, SKELETON_MAX_MS);
    return () => clearTimeout(timer);
  }, [loading, onTimeout]);

  if (!loading) return <>{children}</>;

  return (
    <div
      className="vyra-skeleton"
      aria-busy="true"
      aria-live="polite"
      data-treatment="skeleton"
      data-timed-out={timedOut || undefined}
      // §10.4 — shimmer becomes a flat block under reduced motion.
      data-shimmer={reduced ? 'flat' : 'shimmer'}
      data-min-ms={SKELETON_MIN_MS}
      data-max-ms={SKELETON_MAX_MS}
    >
      {/* The real subtree, hidden — identical geometry by construction. */}
      <div aria-hidden="true" data-skeleton-geometry>{children}</div>
    </div>
  );
}

export interface InlineSpinnerProps {
  label: string;
  sizePx?: number;
}

export function InlineSpinner({ label, sizePx = 16 }: InlineSpinnerProps) {
  if (sizePx > INLINE_SPINNER_MAX_PX) {
    throw new Error(
      `§18.1: an inline spinner is capped at ${INLINE_SPINNER_MAX_PX}px. ` +
        `A larger spinner is a full-page spinner wearing a smaller name.`,
    );
  }
  return <span role="status" aria-label={label} data-treatment="inline-spinner" data-size={sizePx} />;
}

export interface DeterminateProgressProps {
  label: string;
  value: number;
  max?: number;
}

/** §18.1 — determinate progress, only where the job is measurable. */
export function DeterminateProgress({ label, value, max = 100 }: DeterminateProgressProps) {
  return (
    <progress
      className="vyra-progress"
      aria-label={label}
      value={value}
      max={max}
      data-treatment="determinate"
    />
  );
}

export interface LiveStateChipProps {
  label: string;
  elapsedSeconds: number;
}

/**
 * §18.1 — indeterminate jobs get a live chip with elapsed time, never a fake
 * progress bar. A progress bar that does not track progress is a lie the user
 * eventually catches.
 */
export function LiveStateChip({ label, elapsedSeconds }: LiveStateChipProps) {
  return (
    <span role="status" className="vyra-live-chip" data-treatment="live-chip" data-elapsed={elapsedSeconds}>
      {label} · {elapsedSeconds}s
    </span>
  );
}

// ── §19 Empty states ───────────────────────────────────────────────────────

/** §19.1 — four kinds, distinct by API. */
export const EMPTY_KINDS = ['first-run', 'filtered', 'absent-by-design', 'restricted'] as const;
export type EmptyKind = (typeof EMPTY_KINDS)[number];

interface EmptyBase {
  /** Required: a generic "No data" fails the copy lint (AC-4). */
  title: string;
  body: string;
}

/**
 * Only `first-run` and `filtered` carry an action, and each carries a specific
 * one. Modelling this as a union means an `absent-by-design` empty state with a
 * primary button is a type error rather than a design review comment.
 */
export type EmptyStateProps =
  | (EmptyBase & { kind: 'first-run'; primaryAction: ReactNode })
  | (EmptyBase & { kind: 'filtered'; onClearFilters: () => void })
  | (EmptyBase & { kind: 'absent-by-design' })
  | (EmptyBase & { kind: 'restricted' });

const GENERIC_COPY = [/^no data$/i, /^nenhum dado$/i, /^empty$/i, /^vazio$/i, /^n\/a$/i];

export function EmptyState(props: EmptyStateProps) {
  for (const pattern of GENERIC_COPY) {
    if (pattern.test(props.title.trim())) {
      throw new Error(
        `§19.1: "${props.title}" is generic empty-state copy. Say what is missing and why.`,
      );
    }
  }

  return (
    <div className="vyra-empty" data-kind={props.kind}>
      {/* §19.2 — the mark is a geometric composition from tokens, never a
          raster image, stock illustration or 3D asset. */}
      <svg className="vyra-empty-mark" aria-hidden="true" data-mark="geometric" viewBox="0 0 48 48">
        <rect x="6" y="6" width="36" height="36" rx="8" fill="none" stroke="currentColor" />
      </svg>
      <h3 className="vyra-type-heading-md">{props.title}</h3>
      <p className="vyra-type-body-md">{props.body}</p>
      {props.kind === 'first-run' && <div className="vyra-empty-action">{props.primaryAction}</div>}
      {props.kind === 'filtered' && (
        <button type="button" className="vyra-button vyra-button-secondary" onClick={props.onClearFilters}>
          {translate('table.empty')}
        </button>
      )}
    </div>
  );
}

// ── §20 Errors ─────────────────────────────────────────────────────────────

/** §20.1 — five scopes. */
export const ERROR_SCOPES = ['field', 'form', 'region', 'page', 'global'] as const;
export type ErrorStateScope = (typeof ERROR_SCOPES)[number];

/**
 * §20.2 — a retry is offered only where a retry is safe.
 *
 * A write retries only with its original Idempotency-Key; without one, retrying
 * risks creating a second billable effect.
 */
export function retryIsSafe(code: ErrorCode, isWrite: boolean, idempotencyKey?: string): boolean {
  const transient: ErrorCode[] = ['provider_unavailable', 'rate_limited', 'internal_error'];
  if (!transient.includes(code)) return false;
  return isWrite ? idempotencyKey !== undefined : true;
}

export interface ErrorStateProps {
  scope: ErrorStateScope;
  code: ErrorCode;
  correlationId?: string;
  isWrite?: boolean;
  idempotencyKey?: string;
  onRetry?: () => void;
}

export function ErrorState({
  scope, code, correlationId, isWrite = false, idempotencyKey, onRetry,
}: ErrorStateProps) {
  /**
   * §20.3 — `not_found` and the restricted/cross-tenant case render
   * identically, and `forbidden` discloses nothing about what the session
   * lacks. Anything else is an existence oracle: "forbidden" tells an attacker
   * the object exists, which is exactly what api-contracts.md §2 avoids by
   * returning 404 on a tenant mismatch.
   */
  const presentation: ErrorPresentation =
    code === 'forbidden' ? presentError('not_found') : presentError(code);

  const canRetry = onRetry !== undefined && retryIsSafe(code, isWrite, idempotencyKey);

  return (
    <div role="alert" className={`vyra-error-state vyra-error-${scope}`} data-scope={scope}
      data-code={presentation.code}>
      <p className="vyra-type-body-md" data-what-happened>{presentation.message}</p>
      <p className="vyra-type-body-sm" data-what-to-do>{presentation.nextAction}</p>
      {canRetry && (
        <button type="button" className="vyra-button vyra-button-secondary" onClick={onRetry}>
          {translate('common.retry')}
        </button>
      )}
      <code className="vyra-type-mono-sm" data-code-chip>{presentation.code}</code>
      {correlationId !== undefined && (
        <button type="button" className="vyra-type-mono-sm" data-correlation-id={correlationId}
          onClick={() => navigator.clipboard?.writeText(correlationId)}>
          {correlationId}
        </button>
      )}
    </div>
  );
}
