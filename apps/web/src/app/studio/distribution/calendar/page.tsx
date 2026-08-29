import { cookies } from 'next/headers';
import { Card, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { TenantOptions, TenantSelect } from '../../../../components/tenant-picker';
import { resolveStudioTenantId } from '../../../../lib/studio-scope';
import { readStudioClientScope } from '../../../../lib/session';
import { CalendarBoard, type UnscheduledItem } from './calendar-board';

/** P15.22/FF-17 — mirrors `STUDIO_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = {
  access: 'authenticated',
  roles: ['OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER', 'ADMIN', 'SUPER_ADMIN'],
};

interface CalendarEntry {
  id: string;
  contentItemId: string;
  channelId: string;
  platform: string;
  campaignId: string | null;
  scheduledFor: string;
  status: string;
  mode: string;
  externalPostId: string | null;
  tenantId?: string;
}

function defaultRange(): { from: string; to: string } {
  const now = new Date();
  const from = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const to = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  return { from: from.toISOString(), to: to.toISOString() };
}

/**
 * P22.08 — the cross-client editorial calendar (§32.12, §27). Reuses the
 * same `GET /studio/calendar` cross-tenant fold as the publishing board
 * (ADR-0037); the client dimension (AC-2) appears only when unscoped, and
 * disappears entirely once a client is selected — `CalendarBoard` folds the
 * client label into each chip's title only in that case.
 *
 * AC-4 (drag/keyboard reschedule) and AC-5 (bulk scheduling) are now wired,
 * over `PATCH /studio/scheduled-publications/{id}` and the existing
 * `POST /studio/content-items/{id}/schedule` respectively — both in
 * `calendar-board.tsx`, the client half of this screen.
 */
export default async function StudioCalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ tenantId?: string; from?: string; to?: string; date?: string }>;
}) {
  const params = await searchParams;
  const { from, to } = { ...defaultRange(), ...params };
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
  const tenantId = resolveStudioTenantId(params.tenantId, await readStudioClientScope());
  const tenantOptions = await TenantOptions(cookieHdr);
  const tenantLabel = (id: string) => tenantOptions.find((t) => t.value === id)?.label ?? id;
  const referenceDate = params.date ?? new Date().toISOString().slice(0, 10);

  let entries: CalendarEntry[] = [];
  let unscheduledItems: UnscheduledItem[] = [];
  let loadError: string | null = null;
  try {
    const query = new URLSearchParams({ from, to });
    if (tenantId) query.set('tenantId', tenantId);
    const result = await apiCall<{ data: CalendarEntry[] }>('GET', `/studio/calendar?${query.toString()}`, { cookieHeader: cookieHdr });
    entries = result.body.data;
    const unscheduled = await apiCall<{ data: UnscheduledItem[] }>('GET', '/studio/unscheduled-items', { cookieHeader: cookieHdr });
    unscheduledItems = unscheduled.body.data;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  return (
    <Card
      variant="object"
      title={translate('studioCalendar.title')}
      eyebrow={translate('calendar.rangeLabel', undefined, {
        from: new Date(from).toLocaleDateString('pt-BR'),
        to: new Date(to).toLocaleDateString('pt-BR'),
      })}
    >
      <form method="get" className="vyra-content-filter-form">
        <TenantSelect options={tenantOptions} defaultValue={tenantId} />
        <input type="hidden" name="from" value={from} />
        <input type="hidden" name="to" value={to} />
        <button type="submit" className="vyra-button vyra-button-secondary">
          {translate('contentTracking.applyFilter')}
        </button>
      </form>

      {loadError ? (
        <div>
          <p className="vyra-type-body-md">{errorPresentation(loadError)?.message}</p>
          <p className="vyra-type-body-sm">{errorPresentation(loadError)?.nextAction}</p>
        </div>
      ) : entries.length === 0 && unscheduledItems.length === 0 ? (
        <p className="vyra-type-body-md">{translate('studioCalendar.empty')}</p>
      ) : (
        <CalendarBoard
          entries={entries.map((e) => ({ ...e, tenantId: e.tenantId ?? tenantId ?? 'unknown' }))}
          unscheduledItems={unscheduledItems}
          tenantId={tenantId}
          tenantLabel={tenantLabel}
          referenceDate={referenceDate}
        />
      )}
    </Card>
  );
}
