import { cookies } from 'next/headers';
import { Card, StatusChip, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { TenantOptions, TenantSelect } from '../../../../components/tenant-picker';
import { resolveStudioTenantId } from '../../../../lib/studio-scope';
import { readStudioClientScope } from '../../../../lib/session';
import { isSelfOnlyRestricted } from '../../../../lib/publishing-gates';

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

function groupByDay(entries: readonly CalendarEntry[]): Array<{ day: string; items: CalendarEntry[] }> {
  const byDay = new Map<string, CalendarEntry[]>();
  const order: string[] = [];
  for (const entry of entries) {
    const day = entry.scheduledFor.slice(0, 10);
    if (!byDay.has(day)) { byDay.set(day, []); order.push(day); }
    byDay.get(day)!.push(entry);
  }
  return order.sort().map((day) => ({ day, items: byDay.get(day)! }));
}

function groupByClient(entries: readonly CalendarEntry[]): Array<{ tenantId: string; items: CalendarEntry[] }> {
  const byTenant = new Map<string, CalendarEntry[]>();
  const order: string[] = [];
  for (const entry of entries) {
    const t = entry.tenantId ?? 'unknown';
    if (!byTenant.has(t)) { byTenant.set(t, []); order.push(t); }
    byTenant.get(t)!.push(entry);
  }
  return order.map((tenantId) => ({ tenantId, items: byTenant.get(tenantId)! }));
}

/**
 * P22.08 — the cross-client editorial calendar (§32.12, §27). Reuses the
 * same `GET /studio/calendar` cross-tenant fold as the publishing board
 * (ADR-0037); the client dimension (AC-2) appears only when unscoped, and
 * disappears entirely once a client is selected rather than repeating a
 * redundant label on every row.
 *
 * Disclosed narrowing (ADR-0037): AC-4's drag-to-schedule/reschedule and
 * AC-5's bulk scheduling are not wired in this pass — no "move an
 * already-scheduled item" transition exists server-side (T17 fires once,
 * from `READY`), only a fresh schedule. This screen renders the real,
 * cross-tenant, gate-aware read; interaction is a follow-up.
 */
export default async function StudioCalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ tenantId?: string; from?: string; to?: string }>;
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

  let entries: CalendarEntry[] = [];
  let loadError: string | null = null;
  try {
    const query = new URLSearchParams({ from, to });
    if (tenantId) query.set('tenantId', tenantId);
    const result = await apiCall<{ data: CalendarEntry[] }>('GET', `/studio/calendar?${query.toString()}`, { cookieHeader: cookieHdr });
    entries = result.body.data;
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
      ) : entries.length === 0 ? (
        <p className="vyra-type-body-md">{translate('studioCalendar.empty')}</p>
      ) : !tenantId ? (
        // AC-2 — unscoped: grouped by client, each chip carrying the client identifier.
        groupByClient(entries).map((group) => (
          <section key={group.tenantId} aria-label={tenantLabel(group.tenantId)}>
            <h3 className="vyra-type-heading-sm">{tenantLabel(group.tenantId)}</h3>
            <ul className="vyra-calendar-list">
              {group.items.map((entry) => (
                <li key={entry.id} className="vyra-calendar-row">
                  <span className="vyra-type-body-md">{entry.platform}</span>
                  <span className="vyra-type-body-sm">{new Date(entry.scheduledFor).toLocaleString('pt-BR')}</span>
                  <StatusChip vocabulary="publication" state={entry.status} />
                  {isSelfOnlyRestricted(entry.platform) && (
                    <span className="vyra-type-body-sm vyra-tone-warning">{translate('publishingBoard.gateTt01Restriction')}</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))
      ) : (
        // AC-2 — scoped: the client dimension disappears entirely.
        groupByDay(entries).map((group) => (
          <section key={group.day} aria-label={group.day}>
            <h3 className="vyra-type-heading-sm">{new Date(group.day).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
            <ul className="vyra-calendar-list">
              {group.items.map((entry) => (
                <li key={entry.id} className="vyra-calendar-row">
                  <span className="vyra-type-body-md">{entry.platform}</span>
                  <span className="vyra-type-body-sm">{new Date(entry.scheduledFor).toLocaleTimeString('pt-BR')}</span>
                  <StatusChip vocabulary="publication" state={entry.status} />
                  {entry.mode && <span className="vyra-type-body-sm">{entry.mode}</span>}
                  {isSelfOnlyRestricted(entry.platform) && (
                    <span className="vyra-type-body-sm vyra-tone-warning">{translate('publishingBoard.gateTt01Restriction')}</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </Card>
  );
}
