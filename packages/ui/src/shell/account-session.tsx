import { Overlay } from '../overlays/overlay';
import { SegmentedControl } from '../primitives/controls';
import { Banner } from '../feedback/feedback';
import { translate } from '../i18n/strings';
import { railCollapsedStorageKey } from './app-shell';
import type { Surface } from './route-manifest';

/**
 * Account menu, session state and session-expiry — §17.3, §31.0, §31.13,
 * `security-architecture.md` §1 (P20.05).
 */

export const THEME_PREFERENCES = ['dark', 'light', 'system'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

export interface AccountMenuProps {
  open: boolean;
  onClose: () => void;
  userName: string;
  surface: Surface;
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  profileHref: string;
  onSignOut: () => void;
}

/** AC-1 — name, active surface, the P18.02 AC-3 theme control, profile link, sign-out. */
export function AccountMenu({ open, onClose, userName, surface, theme, onThemeChange, profileHref, onSignOut }: AccountMenuProps) {
  return (
    <Overlay kind="popover" open={open} onClose={onClose} title={translate('account.menuLabel')}>
      <p className="vyra-type-body-md">{userName}</p>
      <p className="vyra-type-label-sm" data-surface={surface}>{surface}</p>
      <SegmentedControl
        label={translate('account.theme')}
        value={theme}
        onChange={(value) => onThemeChange(value as ThemePreference)}
        options={[
          { value: 'dark', label: translate('account.themeDark') },
          { value: 'light', label: translate('account.themeLight') },
          { value: 'system', label: translate('account.themeSystem') },
        ]}
      />
      <a href={profileHref}>{translate('account.profileLink')}</a>
      <button type="button" onClick={onSignOut}>{translate('account.signOut')}</button>
    </Overlay>
  );
}

// ── §17.3 / AC-2 — session-expiry global banner ─────────────────────────────

export interface SessionExpiryBannerProps {
  secondsRemaining: number;
  /** Configuration, never a constant (AC-2). */
  warningMarginSeconds: number;
  onExtend: () => void;
}

export function SessionExpiryBanner({ secondsRemaining, warningMarginSeconds, onExtend }: SessionExpiryBannerProps) {
  if (secondsRemaining > warningMarginSeconds) return null;
  return (
    <Banner scope="global" tone="warning" message={translate('session.expiringMessage')}
      action={{ label: translate('session.extend'), onAction: onExtend }} />
  );
}

// ── AC-3 — no work lost across a forced re-authentication ──────────────────

const DIRTY_BUFFER_KEY = 'vyra.dirty-buffer';

export interface DirtyBuffer {
  readonly route: string;
  readonly data: unknown;
  readonly savedAt: string;
}

/** Called when a session expires with unsaved input, before the redirect to sign-in. */
export function saveDirtyBuffer(route: string, data: unknown, now: () => Date = () => new Date()): void {
  try {
    globalThis.localStorage?.setItem(DIRTY_BUFFER_KEY, JSON.stringify({ route, data, savedAt: now().toISOString() } satisfies DirtyBuffer));
  } catch {
    // Storage may be unavailable; the buffer simply does not survive the round-trip.
  }
}

export function readDirtyBuffer(): DirtyBuffer | null {
  try {
    const raw = globalThis.localStorage?.getItem(DIRTY_BUFFER_KEY);
    return raw ? (JSON.parse(raw) as DirtyBuffer) : null;
  } catch {
    return null;
  }
}

export function clearDirtyBuffer(): void {
  try {
    globalThis.localStorage?.removeItem(DIRTY_BUFFER_KEY);
  } catch {
    // Nothing to clear if storage is unavailable in the first place.
  }
}

/**
 * AC-3 — after re-authentication, restore the buffer only if it belongs to
 * the route the user landed back on; a buffer for a different route is not
 * this screen's to consume.
 */
export function restoreDirtyBufferForRoute(currentRoute: string): unknown | null {
  const buffer = readDirtyBuffer();
  if (!buffer || buffer.route !== currentRoute) return null;
  clearDirtyBuffer();
  return buffer.data;
}

// ── AC-4 — a revoked session resolves neutrally ─────────────────────────────

export function SessionRevokedNotice({ onSignInAgain }: { onSignInAgain: () => void }) {
  return (
    <div role="alert" className="vyra-session-revoked">
      <p className="vyra-type-heading-md">{translate('session.revokedTitle')}</p>
      <p className="vyra-type-body-md">{translate('session.revokedBody')}</p>
      <button type="button" onClick={onSignInAgain}>{translate('session.signInAgain')}</button>
    </div>
  );
}

// ── AC-5 — sign-out clears local preferences that could identify the previous user ──

/** Every local-storage key a shell primitive owns. Extended as new per-user client preferences are added. */
export function clientPreferenceKeys(surfaces: readonly Surface[] = ['portal', 'studio', 'control']): string[] {
  return surfaces.map((s) => railCollapsedStorageKey(s));
}

export function clearClientPreferences(surfaces?: readonly Surface[]): void {
  try {
    for (const key of clientPreferenceKeys(surfaces)) globalThis.localStorage?.removeItem(key);
    clearDirtyBuffer();
  } catch {
    // No cached preference survives sign-out either way once storage is gone.
  }
}
