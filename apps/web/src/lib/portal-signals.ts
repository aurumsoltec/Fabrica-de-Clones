import 'server-only';
import { apiCall } from './api';

/**
 * Portal shell signals (P21.01 AC-1) — the topbar's Twin chip and
 * notification bell need data no dedicated endpoint exists for (NG1: no new
 * API resource). Both derive from calls the Portal already makes elsewhere
 * (`GET /content-items`, `GET /digital-twin/status` — see
 * `portal/dashboard/page.tsx`), composed here so `portal/layout.tsx` can
 * feed the shell that wraps every screen, not only the dashboard.
 *
 * `type`/`objectHref` follow `@vyra/ui`'s `NotificationItem` shape
 * (`shell/notification-centre.tsx`) — `category` is derived from `type` by
 * that package, never authored here (its own `GATE-NOTIF01` structural
 * defence). There is no persisted "read" flag anywhere in the API, so every
 * item here is unread; the topbar widget tracks read state client-side only
 * (`portal-topbar-extras.tsx`), a per-viewer convenience, not a source of
 * truth.
 */

export type PortalNotificationType = 'approval' | 'blocked' | 'failed';

export interface PortalNotificationSignal {
  readonly id: string;
  readonly type: PortalNotificationType;
  readonly messageKey: 'notif.scriptReviewMessage' | 'notif.videoReviewMessage' | 'notif.blockedMessage' | 'notif.failedMessage';
  readonly createdAt: string;
  readonly objectHref: string;
}

export interface PortalTopbarSignals {
  readonly twinStatus: string | null;
  readonly notifications: readonly PortalNotificationSignal[];
}

interface ContentItemSignalRow {
  id: string;
  state: string;
  updatedAt: string;
}

interface TwinStatusResponse {
  twin: { status: string } | null;
}

const STATE_TO_SIGNAL: Readonly<Record<string, { type: PortalNotificationType; messageKey: PortalNotificationSignal['messageKey'] }>> = {
  SCRIPT_REVIEW: { type: 'approval', messageKey: 'notif.scriptReviewMessage' },
  VIDEO_REVIEW: { type: 'approval', messageKey: 'notif.videoReviewMessage' },
  BLOCKED: { type: 'blocked', messageKey: 'notif.blockedMessage' },
  FAILED: { type: 'failed', messageKey: 'notif.failedMessage' },
};

/** §21.2 — `SCRIPT_REVIEW`/`VIDEO_REVIEW` sort first; `BLOCKED`/`FAILED` follow. Never silently reordered by fetch order. */
const TYPE_ORDER: readonly PortalNotificationType[] = ['approval', 'blocked', 'failed'];

export async function getPortalTopbarSignals(cookieHeader: string): Promise<PortalTopbarSignals> {
  const [itemsResult, twinResult] = await Promise.allSettled([
    apiCall<{ data: ContentItemSignalRow[] }>('GET', '/content-items?limit=50', { cookieHeader }),
    apiCall<TwinStatusResponse>('GET', '/digital-twin/status', { cookieHeader }),
  ]);

  const notifications: PortalNotificationSignal[] = [];
  if (itemsResult.status === 'fulfilled') {
    for (const item of itemsResult.value.body.data) {
      const signal = STATE_TO_SIGNAL[item.state];
      if (!signal) continue;
      notifications.push({
        id: item.id,
        type: signal.type,
        messageKey: signal.messageKey,
        createdAt: item.updatedAt,
        objectHref: `/portal/content/${item.id}`,
      });
    }
  }
  notifications.sort((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type));

  const twinStatus = twinResult.status === 'fulfilled' ? (twinResult.value.body.twin?.status ?? 'absent') : null;

  return { twinStatus, notifications };
}
