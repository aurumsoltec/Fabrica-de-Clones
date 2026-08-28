'use client';

import { useEffect } from 'react';
import type { ErrorCode } from '@vyra/contracts';
import { ErrorState } from '../states/states';
import { translate } from '../i18n/strings';
import { saveDirtyBuffer, restoreDirtyBufferForRoute } from './account-session';

/**
 * Global error, not-found and offline surfaces — §20.1-§20.3, FF-20
 * (P20.08).
 *
 * AC-2/AC-3's non-disclosure equality is not re-implemented here: `ErrorState`
 * (P18.14) already maps `forbidden` to the exact same `not_found` presentation
 * (see `states.tsx`'s "existence oracle" comment) — the two ACs are the same
 * property this file's `GlobalSurface` inherits by composing that component
 * rather than by any logic of its own.
 */

export const GLOBAL_SURFACE_KINDS = ['not_found', 'forbidden', 'server_error', 'offline'] as const;
export type GlobalSurfaceKind = (typeof GLOBAL_SURFACE_KINDS)[number];

const KIND_TO_ERROR_CODE: Readonly<Record<Exclude<GlobalSurfaceKind, 'offline'>, ErrorCode>> = {
  not_found: 'not_found',
  forbidden: 'forbidden',
  server_error: 'internal_error',
};

/** AC-6 — the only two fields an error metric may carry. Never the payload. */
export interface ErrorMetric {
  readonly code: ErrorCode;
  readonly screenId: string;
}

export function reportErrorMetric(code: ErrorCode, screenId: string): ErrorMetric {
  return { code, screenId };
}

export interface GlobalSurfaceProps {
  kind: Exclude<GlobalSurfaceKind, 'offline'>;
  screenId: string;
  correlationId?: string;
  onRetry?: () => void;
  isWrite?: boolean;
  idempotencyKey?: string;
  /** AC-6 — called with `{ code, screenId }` only; never the raw error payload. */
  onMetric?: (metric: ErrorMetric) => void;
}

/**
 * AC-1 — rendered as ordinary page content: the caller composes this inside
 * `AppShell`, so the rail stays present (AE6) the same way any other page
 * does. AC-4's anatomy (what happened / what to do / recovery action / code
 * chip / copyable correlation id) and FF-20 (no vendor text, no stack trace)
 * are `ErrorState`'s existing contract.
 */
export function GlobalSurface({ kind, screenId, correlationId, onRetry, isWrite, idempotencyKey, onMetric }: GlobalSurfaceProps) {
  const code = KIND_TO_ERROR_CODE[kind];

  // AC-6 — emitted once per surface appearance, as an effect rather than
  // during render (a render may run more than once without this actually
  // reaching a user).
  useEffect(() => {
    onMetric?.(reportErrorMetric(code, screenId));
    // `onMetric` deliberately excluded: a caller passing a fresh inline
    // function on every render must not cause this to re-fire.
  }, [code, screenId]);

  return (
    <ErrorState scope="page" code={code} correlationId={correlationId} onRetry={onRetry} isWrite={isWrite} idempotencyKey={idempotencyKey} />
  );
}

// ── AC-5 — offline: nothing was lost, retry, preserve unsaved input ────────

export interface OfflineSurfaceProps {
  onRetry: () => void;
}

export function OfflineSurface({ onRetry }: OfflineSurfaceProps) {
  return (
    <div role="alert" className="vyra-offline-surface" data-scope="page">
      <p className="vyra-type-heading-md">{translate('offline.title')}</p>
      <p className="vyra-type-body-md">{translate('offline.body')}</p>
      <button type="button" onClick={onRetry}>{translate('common.retry')}</button>
    </div>
  );
}

/** AC-5 — reuses the same dirty-buffer contract session-expiry uses (P20.05): saved before the disconnect, restored only on the same route once reconnected. */
export const saveOfflineBuffer = saveDirtyBuffer;
export const restoreOfflineBufferForRoute = restoreDirtyBufferForRoute;
