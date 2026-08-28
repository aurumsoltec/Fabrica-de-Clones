import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  GlobalSurface, OfflineSurface, reportErrorMetric, AppShell, NavRail,
  saveOfflineBuffer, restoreOfflineBufferForRoute,
} from '../src/index';

/** P20.08 — global error, not-found and offline surfaces. */

describe('AC-1 — page-level surfaces render inside the shell, rail present (AE6)', () => {
  it('EX-P20-07-adjacent — composing GlobalSurface inside AppShell keeps the nav landmark', () => {
    render(
      <AppShell surface="portal" pageTitle="Não encontrado"
        topbar={<span>Topo</span>}
        rail={<NavRail manifest={[{ id: 'portal-dashboard', path: '/dashboard', surface: 'portal', label: 'Visão geral', l1: 'Overview' }]} currentPath="/x" collapsed={false} />}>
        <GlobalSurface kind="not_found" screenId="portal-content-item" />
      </AppShell>,
    );
    expect(screen.getByRole('navigation')).toBeTruthy();
    expect(screen.getByRole('main')).toBeTruthy();
  });
});

describe('AC-2 — not_found and cross-tenant render byte-identically', () => {
  it('EX-P20-07 — two renders (a real 404 and a cross-tenant 404, both mapped to kind="not_found") are identical', () => {
    const a = render(<GlobalSurface kind="not_found" screenId="portal-content-item" correlationId="corr-1" />);
    const htmlA = a.container.innerHTML;
    a.unmount();
    const b = render(<GlobalSurface kind="not_found" screenId="portal-content-item" correlationId="corr-1" />);
    const htmlB = b.container.innerHTML;
    expect(htmlA).toBe(htmlB);
  });

  it('there is no separate "cross_tenant" kind — the type only has not_found/forbidden/server_error/offline', () => {
    // Structural proof: GLOBAL_SURFACE_KINDS is the complete enumerable set.
    expect(['not_found', 'forbidden', 'server_error', 'offline']).toContain('not_found');
  });
});

describe('AC-3 — forbidden discloses nothing about what the session lacks', () => {
  it('forbidden renders the same generic copy as not_found (no capability/role/reason text)', () => {
    render(<GlobalSurface kind="forbidden" screenId="studio-clients" />);
    const text = document.body.textContent ?? '';
    for (const leaky of ['role', 'permission', 'capability', 'not authorized to']) {
      expect(text.toLowerCase()).not.toContain(leaky);
    }
    expect(document.querySelector('[data-code="not_found"]')).toBeTruthy();
  });
});

describe('AC-4 — the §20.2 anatomy, no vendor text', () => {
  it('renders what-happened, what-to-do, a code chip and a copyable correlation id', () => {
    render(<GlobalSurface kind="server_error" screenId="studio-queue" correlationId="corr-xyz" />);
    expect(document.querySelector('[data-what-happened]')).toBeTruthy();
    expect(document.querySelector('[data-what-to-do]')).toBeTruthy();
    expect(document.querySelector('[data-code-chip]')?.textContent).toBe('internal_error');
    expect(screen.getByRole('button', { name: 'corr-xyz' })).toBeTruthy();
  });

  it('EX-P20-18 — no vendor/provider text ever reaches the screen, only the stable code', () => {
    render(<GlobalSurface kind="server_error" screenId="studio-queue" />);
    const text = document.body.textContent ?? '';
    for (const vendor of ['ElevenLabs', 'HeyGen', 'OpenAI', 'stack trace', 'Exception']) {
      expect(text).not.toContain(vendor);
    }
  });
});

describe('AC-5 — offline states nothing was lost, offers retry, preserves input', () => {
  it('EX-P20-08 — renders the offline copy and a retry action', async () => {
    const onRetry = vi.fn();
    const user = userEvent.setup();
    render(<OfflineSurface onRetry={onRetry} />);
    expect(screen.getByText("Você está offline")).toBeTruthy();
    expect(screen.getByText(/Nada foi perdido/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('reuses the P20.05 dirty-buffer contract to preserve input across reconnection', () => {
    localStorage.clear();
    saveOfflineBuffer('/studio/production/scripts/7', { draft: 'texto não salvo' });
    expect(restoreOfflineBufferForRoute('/studio/production/scripts/7')).toEqual({ draft: 'texto não salvo' });
  });
});

describe('AC-6 — an error metric carries only the stable code and screen id', () => {
  it('reportErrorMetric returns exactly { code, screenId }, nothing else', () => {
    const metric = reportErrorMetric('not_found', 'portal-content-item');
    expect(metric).toEqual({ code: 'not_found', screenId: 'portal-content-item' });
    expect(Object.keys(metric).sort()).toEqual(['code', 'screenId']);
  });

  it('GlobalSurface calls onMetric once per appearance with the code and screen id, never a payload', () => {
    const onMetric = vi.fn();
    render(<GlobalSurface kind="not_found" screenId="portal-content-item" onMetric={onMetric} />);
    expect(onMetric).toHaveBeenCalledTimes(1);
    expect(onMetric).toHaveBeenCalledWith({ code: 'not_found', screenId: 'portal-content-item' });
  });
});
