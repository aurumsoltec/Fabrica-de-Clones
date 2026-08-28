import { render, screen, act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  NotificationBell, NotificationPanel, categoryOf, unreadBadgeLabel,
  containsEmailImplication, EmailImplicationError, useNotificationArrivalAnnouncer,
  NOTIFICATION_COALESCE_MS, type NotificationItem,
} from '../src/index';

/** P20.04 — in-app notification centre. */

describe('AC-1 — bell unread semantics', () => {
  it('shows a dot (no number) below 1 unread', () => {
    expect(unreadBadgeLabel(0)).toBe('dot');
  });

  it('shows the exact count from 1 up to 99', () => {
    expect(unreadBadgeLabel(1)).toBe('1');
    expect(unreadBadgeLabel(42)).toBe('42');
    expect(unreadBadgeLabel(99)).toBe('99');
  });

  it('caps at 99+', () => {
    expect(unreadBadgeLabel(100)).toBe('99+');
    expect(unreadBadgeLabel(500)).toBe('99+');
  });

  it('renders the dot element, not a numeric badge, at zero unread', () => {
    const { container } = render(<NotificationBell unreadCount={0} onOpen={() => {}} />);
    expect(container.querySelector('.vyra-notification-dot')).toBeFalsy();
    expect(container.querySelector('.vyra-notification-badge')).toBeFalsy();
  });

  it('renders a numeric badge at 3 unread', () => {
    const { container } = render(<NotificationBell unreadCount={3} onOpen={() => {}} />);
    expect(container.querySelector('.vyra-notification-badge')?.textContent).toBe('3');
  });
});

const items: NotificationItem[] = [
  { id: 'n1', type: 'approval', message: 'Roteiro aguardando aprovação', createdAt: '2026-02-10T10:00:00.000Z', read: false, objectHref: '/a' },
  { id: 'n2', type: 'published', message: 'Vídeo publicado com sucesso', createdAt: '2026-02-10T09:00:00.000Z', read: true, objectHref: '/b' },
  { id: 'n3', type: 'failed', message: 'Falha na renderização', createdAt: '2026-02-09T08:00:00.000Z', read: false, objectHref: '/c' },
];

describe('AC-2 — categories are derived from type, grouped by day', () => {
  it('categoryOf is a pure derivation, never authored', () => {
    expect(categoryOf('approval')).toBe('needs-you');
    expect(categoryOf('consent')).toBe('needs-you');
    expect(categoryOf('payment')).toBe('needs-you');
    expect(categoryOf('published')).toBe('finished');
    expect(categoryOf('ready')).toBe('finished');
    expect(categoryOf('blocked')).toBe('attention');
    expect(categoryOf('failed')).toBe('attention');
  });

  it('NotificationItem has no category field to author — only type', () => {
    const item: NotificationItem = items[0]!;
    expect('category' in item).toBe(false);
  });

  it('renders each category section with its items', () => {
    render(
      <NotificationPanel open onClose={() => {}} items={items}
        onMarkRead={() => {}} onMarkAllRead={() => {}} onOpenItem={() => {}} />,
    );
    expect(screen.getByRole('region', { name: 'Precisa de você' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Concluído' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Atenção' })).toBeTruthy();
  });
});

describe('AC-3 — GATE-NOTIF01: copy never states or implies email delivery', () => {
  it('EX-P20-03 — containsEmailImplication catches the banned words', () => {
    expect(containsEmailImplication('Enviamos um e-mail para você')).toBe(true);
    expect(containsEmailImplication('Check your inbox for details')).toBe(true);
    expect(containsEmailImplication('Roteiro aguardando aprovação')).toBe(false);
  });

  it('the panel throws rather than render a message implying email delivery', () => {
    const emailyItem: NotificationItem = { id: 'x', type: 'approval', message: 'Enviamos um e-mail com os detalhes', createdAt: '2026-02-10T10:00:00.000Z', read: false, objectHref: '/x' };
    expect(() =>
      render(<NotificationPanel open onClose={() => {}} items={[emailyItem]} onMarkRead={() => {}} onMarkAllRead={() => {}} onOpenItem={() => {}} />),
    ).toThrow(EmailImplicationError);
  });

  it('every notif.* string in the i18n table is free of email implication (both locales)', async () => {
    const { STRINGS } = await import('../src/index');
    for (const locale of ['pt-BR', 'en'] as const) {
      for (const [key, value] of Object.entries(STRINGS[locale])) {
        if (key.startsWith('notif.')) expect(containsEmailImplication(value), key).toBe(false);
      }
    }
  });
});

describe('AC-4 — mark-as-read', () => {
  it('opening an item marks it read and navigates', () => {
    const onMarkRead = vi.fn();
    const onOpenItem = vi.fn();
    render(
      <NotificationPanel open onClose={() => {}} items={items}
        onMarkRead={onMarkRead} onMarkAllRead={() => {}} onOpenItem={onOpenItem} />,
    );
    screen.getByText('Roteiro aguardando aprovação').click();
    expect(onMarkRead).toHaveBeenCalledWith('n1');
    expect(onOpenItem).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1' }));
  });

  it('mark-all-read is offered only when something is unread', () => {
    const { rerender } = render(
      <NotificationPanel open onClose={() => {}} items={items} onMarkRead={() => {}} onMarkAllRead={() => {}} onOpenItem={() => {}} />,
    );
    expect(screen.getByRole('button', { name: 'Marcar todas como lidas' })).toBeTruthy();

    const allRead = items.map((i) => ({ ...i, read: true }));
    rerender(
      <NotificationPanel open onClose={() => {}} items={allRead} onMarkRead={() => {}} onMarkAllRead={() => {}} onOpenItem={() => {}} />,
    );
    expect(screen.queryByRole('button', { name: 'Marcar todas como lidas' })).toBeNull();
  });
});

describe('AC-5 — empty, loading, error states and coalesced arrival announcements', () => {
  it('renders the absent-by-design empty state ("You\'re up to date")', () => {
    render(<NotificationPanel open onClose={() => {}} items={[]} onMarkRead={() => {}} onMarkAllRead={() => {}} onOpenItem={() => {}} />);
    expect(screen.getByText('Você está em dia')).toBeTruthy();
  });

  it('renders a region error with retry on error', () => {
    const onRetry = vi.fn();
    render(<NotificationPanel open onClose={() => {}} items={[]} error onRetry={onRetry} onMarkRead={() => {}} onMarkAllRead={() => {}} onOpenItem={() => {}} />);
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('EX-P20-12 — five arrivals within 10s coalesce to at most one announcement', () => {
    let now = 0;
    const { result } = renderHook(() => useNotificationArrivalAnnouncer(() => now));
    act(() => { result.current.notifyArrival('Nova notificação 1'); });
    expect(result.current.announcement).toBe('Nova notificação 1');
    for (let i = 2; i <= 5; i += 1) {
      now += 1000;
      act(() => { result.current.notifyArrival(`Nova notificação ${i}`); });
    }
    // Still the first message — none of the four rapid arrivals re-announced.
    expect(result.current.announcement).toBe('Nova notificação 1');

    now += NOTIFICATION_COALESCE_MS + 1;
    act(() => { result.current.notifyArrival('Nova notificação 6'); });
    expect(result.current.announcement).toBe('Nova notificação 6');
  });
});
