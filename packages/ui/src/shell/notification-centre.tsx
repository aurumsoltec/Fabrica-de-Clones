'use client';

import { useRef, useState } from 'react';
import { Overlay } from '../overlays/overlay';
import { EmptyState, ErrorState, Skeleton } from '../states/states';
import { BellGlyph } from '../icons/semantic';
import { translate, type StringKey } from '../i18n/strings';

/**
 * The in-app notification centre — §3.4 (P20.04).
 *
 * `ADR-0027` leaves `EmailProvider` unimplemented and `GATE-NOTIF01` open, so
 * the one rule that keeps the gate honest is structural here: `category` is
 * never a field on `NotificationItem` — it is *derived* from `type` by
 * `categoryOf`, so a caller cannot author "needs you" onto a `published`
 * notification, and `assertNoEmailImplication` runs on every rendered
 * message so a string implying delivery cannot silently ship.
 */

export const NOTIFICATION_TYPES = ['approval', 'consent', 'payment', 'published', 'ready', 'blocked', 'failed'] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATION_CATEGORIES = ['needs-you', 'finished', 'attention'] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

const CATEGORY_BY_TYPE: Readonly<Record<NotificationType, NotificationCategory>> = {
  approval: 'needs-you', consent: 'needs-you', payment: 'needs-you',
  published: 'finished', ready: 'finished',
  blocked: 'attention', failed: 'attention',
};

export function categoryOf(type: NotificationType): NotificationCategory {
  return CATEGORY_BY_TYPE[type];
}

export interface NotificationItem {
  readonly id: string;
  readonly type: NotificationType;
  readonly message: string;
  readonly createdAt: string;
  readonly read: boolean;
  readonly objectHref: string;
}

/** AC-3 — `GATE-NOTIF01`: the copy must never state or imply an email was sent. */
const EMAIL_IMPLICATION_PATTERNS = [
  /\bemail\b/i, /\be-mail\b/i, /\binbox\b/i, /\bcaixa de entrada\b/i,
  /\benviad[ao] (?:por|para o seu) e-?mail\b/i, /\bsent to you\b/i, /\bcheck your\b/i,
];

export function containsEmailImplication(text: string): boolean {
  return EMAIL_IMPLICATION_PATTERNS.some((pattern) => pattern.test(text));
}

export class EmailImplicationError extends Error {
  constructor(message: string) {
    super(`GATE-NOTIF01: notification copy implies email delivery, which does not exist: "${message}"`);
    this.name = 'EmailImplicationError';
  }
}

/** AC-1 — no numeric badge below 1; numeric to 99+ above. */
export function unreadBadgeLabel(count: number): 'dot' | string {
  if (count <= 0) return 'dot';
  return count > 99 ? '99+' : String(count);
}

export interface NotificationBellProps {
  unreadCount: number;
  onOpen: () => void;
}

export function NotificationBell({ unreadCount, onOpen }: NotificationBellProps) {
  const badge = unreadBadgeLabel(unreadCount);
  return (
    <button
      type="button"
      className="vyra-notification-bell"
      onClick={onOpen}
      aria-label={unreadCount > 0 ? translate('notif.unreadCount', undefined, { count: unreadCount }) : translate('notif.bell')}
    >
      <BellGlyph />
      {badge === 'dot' ? null : <span className="vyra-notification-badge" data-badge={badge}>{badge}</span>}
      {unreadCount > 0 && badge === 'dot' && <span className="vyra-notification-dot" aria-hidden="true" />}
    </button>
  );
}

function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

function groupByDay(items: readonly NotificationItem[]): Array<{ day: string; items: NotificationItem[] }> {
  const order: string[] = [];
  const byDay = new Map<string, NotificationItem[]>();
  for (const item of items) {
    const key = dayKey(item.createdAt);
    if (!byDay.has(key)) { byDay.set(key, []); order.push(key); }
    byDay.get(key)!.push(item);
  }
  return order.map((day) => ({ day, items: byDay.get(day)! }));
}

export interface NotificationPanelProps {
  open: boolean;
  onClose: () => void;
  items: readonly NotificationItem[];
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onOpenItem: (item: NotificationItem) => void;
  /** `< md` per §22.2 — a bottom sheet instead of a right drawer. Decided by the caller's breakpoint. */
  compact?: boolean;
}

const CATEGORY_LABEL: Readonly<Record<NotificationCategory, StringKey>> = {
  'needs-you': 'notif.categoryNeedsYou',
  finished: 'notif.categoryFinished',
  attention: 'notif.categoryAttention',
};

export function NotificationPanel({
  open, onClose, items, loading = false, error = false, onRetry,
  onMarkRead, onMarkAllRead, onOpenItem, compact = false,
}: NotificationPanelProps) {
  const unread = items.filter((i) => !i.read).length;

  return (
    <Overlay kind={compact ? 'bottom-sheet' : 'drawer'} open={open} onClose={onClose} title={translate('notif.panelTitle')} size="sm"
      footer={unread > 0 ? <button type="button" onClick={onMarkAllRead}>{translate('notif.markAllRead')}</button> : undefined}>
      {loading && <Skeleton loading><div style={{ height: 4 }} /></Skeleton>}
      {!loading && error && <ErrorState scope="region" code="provider_unavailable" onRetry={onRetry} isWrite={false} />}
      {!loading && !error && items.length === 0 && (
        <EmptyState kind="absent-by-design" title={translate('notif.emptyTitle')} body={translate('notif.emptyBody')} />
      )}
      {!loading && !error && items.length > 0 && (
        <>
          {(['needs-you', 'finished', 'attention'] as const).map((category) => {
            const inCategory = items.filter((i) => categoryOf(i.type) === category);
            if (inCategory.length === 0) return null;
            return (
              <section key={category} aria-label={translate(CATEGORY_LABEL[category])}>
                <p className="vyra-type-label-sm">{translate(CATEGORY_LABEL[category])}</p>
                {groupByDay(inCategory).map((group) => (
                  <div key={group.day}>
                    <p className="vyra-type-mono-sm">{group.day}</p>
                    <ul>
                      {group.items.map((item) => {
                        if (containsEmailImplication(item.message)) throw new EmailImplicationError(item.message);
                        return (
                          <li key={item.id}>
                            <button
                              type="button"
                              data-read={item.read}
                              onClick={() => { onMarkRead(item.id); onOpenItem(item); }}
                            >
                              {item.message}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </section>
            );
          })}
        </>
      )}
    </Overlay>
  );
}

/** AC-5 — §17.4: arrivals coalesce to at most one announcement per 10s. */
export const NOTIFICATION_COALESCE_MS = 10_000;

export function useNotificationArrivalAnnouncer(now: () => number = Date.now) {
  const [announcement, setAnnouncement] = useState('');
  const last = useRef(Number.NEGATIVE_INFINITY);

  const notifyArrival = (message: string) => {
    const at = now();
    if (at - last.current >= NOTIFICATION_COALESCE_MS) {
      last.current = at;
      setAnnouncement(message);
    }
  };

  return { announcement, notifyArrival };
}
