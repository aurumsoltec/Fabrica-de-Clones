'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  NotificationBell,
  NotificationPanel,
  StatusChip,
  translate,
  useShellBreakpoint,
  type NotificationItem,
} from '@vyra/ui';
import type { PortalNotificationSignal, PortalTopbarSignals } from '../lib/portal-signals';

/**
 * The Portal-only topbar chrome (P21.01 AC-1, §31.0): `Request content`,
 * the Twin chip (shown only when the twin is not `active`) and the
 * notification bell. Studio/Control render none of this — `SurfaceShell`
 * takes it as an optional `portalExtras` slot rather than branching on
 * `surface` internally (NG5 — this file, not `packages/ui`, is where a
 * Portal-specific composition belongs).
 *
 * "Read" has no server representation (no notifications API exists — NG1),
 * so it is tracked in `localStorage` as a pure per-viewer convenience; a
 * fresh browser or a cleared profile simply shows everything as unread
 * again, which is the correct fallback, not a bug.
 */

const READ_STORAGE_KEY = 'vyra-portal-notif-read-ids';

function loadReadIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(READ_STORAGE_KEY);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
}

function saveReadIds(ids: Set<string>): void {
  try {
    window.localStorage.setItem(READ_STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    // Storage unavailable (private mode, quota) — read state simply resets; not load-bearing.
  }
}

function toNotificationItem(signal: PortalNotificationSignal, read: boolean): NotificationItem {
  return {
    id: signal.id,
    type: signal.type,
    message: translate(signal.messageKey),
    createdAt: signal.createdAt,
    read,
    objectHref: signal.objectHref,
  };
}

export interface PortalTopbarExtrasProps {
  signals: PortalTopbarSignals;
}

export function PortalTopbarExtras({ signals }: PortalTopbarExtrasProps) {
  const router = useRouter();
  const breakpoint = useShellBreakpoint();
  const [readIds, setReadIds] = useState<Set<string>>(() => new Set());
  const [panelOpen, setPanelOpen] = useState(false);

  useEffect(() => {
    setReadIds(loadReadIds());
  }, []);

  const items = signals.notifications.map((s) => toNotificationItem(s, readIds.has(s.id)));
  const unreadCount = items.filter((i) => !i.read).length;

  const markRead = (id: string) => {
    setReadIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      saveReadIds(next);
      return next;
    });
  };

  const markAllRead = () => {
    setReadIds((prev) => {
      const next = new Set(prev);
      for (const item of items) next.add(item.id);
      saveReadIds(next);
      return next;
    });
  };

  const showTwinChip = signals.twinStatus !== null && signals.twinStatus !== 'active';

  return (
    <div className="vyra-portal-topbar-extras">
      <Link href="/portal/content/new" className="vyra-button vyra-button-primary">
        {translate('shell.requestContent')}
      </Link>
      {showTwinChip && (
        <span aria-label={translate('shell.twinChipAria')}>
          <StatusChip vocabulary="twin" state={signals.twinStatus!} />
        </span>
      )}
      <NotificationBell unreadCount={unreadCount} onOpen={() => setPanelOpen(true)} />
      <NotificationPanel
        open={panelOpen}
        onClose={() => setPanelOpen(false)}
        items={items}
        onMarkRead={markRead}
        onMarkAllRead={markAllRead}
        onOpenItem={(item) => {
          setPanelOpen(false);
          router.push(item.objectHref);
        }}
        compact={breakpoint === 'xs' || breakpoint === 'sm'}
      />
    </div>
  );
}
