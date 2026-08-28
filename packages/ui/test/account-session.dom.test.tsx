import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  AccountMenu, SessionExpiryBanner, SessionRevokedNotice,
  saveDirtyBuffer, readDirtyBuffer, clearDirtyBuffer, restoreDirtyBufferForRoute,
  clientPreferenceKeys, clearClientPreferences, railCollapsedStorageKey,
} from '../src/index';

/** P20.05 — account menu, session state and session-expiry experience. */

describe('AC-1 — account menu', () => {
  it('renders user name, active surface, theme control, profile link and sign-out', () => {
    render(
      <AccountMenu open onClose={() => {}} userName="Ana Souza" surface="studio"
        theme="dark" onThemeChange={() => {}} profileHref="/account/profile" onSignOut={() => {}} />,
    );
    expect(screen.getByText('Ana Souza')).toBeTruthy();
    expect(screen.getByRole('tablist', { name: 'Tema' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Perfil e segurança' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sair' })).toBeTruthy();
  });

  it('changing the theme control calls onThemeChange', async () => {
    const user = userEvent.setup();
    const onThemeChange = vi.fn();
    render(
      <AccountMenu open onClose={() => {}} userName="Ana" surface="studio"
        theme="dark" onThemeChange={onThemeChange} profileHref="/x" onSignOut={() => {}} />,
    );
    await user.click(screen.getByRole('tab', { name: 'Claro' }));
    expect(onThemeChange).toHaveBeenCalledWith('light');
  });

  it('sign-out fires the callback', async () => {
    const user = userEvent.setup();
    const onSignOut = vi.fn();
    render(
      <AccountMenu open onClose={() => {}} userName="Ana" surface="portal"
        theme="dark" onThemeChange={() => {}} profileHref="/x" onSignOut={onSignOut} />,
    );
    await user.click(screen.getByRole('button', { name: 'Sair' }));
    expect(onSignOut).toHaveBeenCalled();
  });
});

describe('AC-2 — session-expiry global banner at a configured margin', () => {
  it('EX-P20-06 — appears once the margin is reached and offers extension', () => {
    render(<SessionExpiryBanner secondsRemaining={45} warningMarginSeconds={60} onExtend={() => {}} />);
    expect(screen.getByText('Sua sessão expira em breve.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Estender sessão' })).toBeTruthy();
  });

  it('renders nothing before the margin is reached', () => {
    const { container } = render(<SessionExpiryBanner secondsRemaining={600} warningMarginSeconds={60} onExtend={() => {}} />);
    expect(container.innerHTML).toBe('');
  });

  it('is a page-level banner (scope=global), never a toast', () => {
    render(<SessionExpiryBanner secondsRemaining={10} warningMarginSeconds={60} onExtend={() => {}} />);
    expect(document.querySelector('.vyra-banner-global')).toBeTruthy();
  });

  it('the margin is a parameter, not a hard-coded constant', () => {
    render(<SessionExpiryBanner secondsRemaining={200} warningMarginSeconds={300} onExtend={() => {}} />);
    expect(screen.getByText('Sua sessão expira em breve.')).toBeTruthy();
  });
});

describe('AC-3 — no work is lost across a forced re-authentication', () => {
  it('EX-P20-13 — a dirty buffer round-trips: saved, restored only for its own route, then cleared', () => {
    localStorage.clear();
    saveDirtyBuffer('/studio/production/scripts/42', { title: 'Rascunho' });
    expect(readDirtyBuffer()).toEqual(
      expect.objectContaining({ route: '/studio/production/scripts/42', data: { title: 'Rascunho' } }),
    );

    // Landing back on a different route first: nothing restores.
    expect(restoreDirtyBufferForRoute('/studio/production/scripts/99')).toBeNull();
    expect(readDirtyBuffer()).not.toBeNull(); // still there — not consumed by the wrong route

    // The correct route restores it, and the buffer is then gone.
    expect(restoreDirtyBufferForRoute('/studio/production/scripts/42')).toEqual({ title: 'Rascunho' });
    expect(readDirtyBuffer()).toBeNull();
  });

  it('clearDirtyBuffer removes it directly', () => {
    saveDirtyBuffer('/x', { a: 1 });
    clearDirtyBuffer();
    expect(readDirtyBuffer()).toBeNull();
  });

  it('reading with no buffer saved returns null, not throwing', () => {
    localStorage.clear();
    expect(readDirtyBuffer()).toBeNull();
  });
});

describe('AC-4 — a revoked session resolves neutrally, disclosing nothing', () => {
  it('renders a neutral title and body with no explanation of the cause', () => {
    render(<SessionRevokedNotice onSignInAgain={() => {}} />);
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('Sua sessão não é mais válida')).toBeTruthy();
    // No word from a revocation-reason vocabulary (e.g. "admin", "policy", "suspicious") appears.
    const text = screen.getByRole('alert').textContent ?? '';
    for (const leaky of ['admin', 'policy', 'suspicious', 'revoked by']) {
      expect(text.toLowerCase()).not.toContain(leaky);
    }
  });

  it('offers a sign-in-again action', async () => {
    const user = userEvent.setup();
    const onSignInAgain = vi.fn();
    render(<SessionRevokedNotice onSignInAgain={onSignInAgain} />);
    await user.click(screen.getByRole('button', { name: 'Entrar novamente' }));
    expect(onSignInAgain).toHaveBeenCalled();
  });
});

describe('AC-5 — sign-out clears local preferences that could identify the previous user', () => {
  it('clearClientPreferences removes every surface rail-collapse key and the dirty buffer', () => {
    for (const surface of ['portal', 'studio', 'control'] as const) {
      localStorage.setItem(railCollapsedStorageKey(surface), 'true');
    }
    saveDirtyBuffer('/x', { a: 1 });

    clearClientPreferences();

    for (const key of clientPreferenceKeys()) expect(localStorage.getItem(key)).toBeNull();
    expect(readDirtyBuffer()).toBeNull();
  });

  it('clientPreferenceKeys can be scoped to specific surfaces', () => {
    expect(clientPreferenceKeys(['portal'])).toEqual([railCollapsedStorageKey('portal')]);
  });
});
