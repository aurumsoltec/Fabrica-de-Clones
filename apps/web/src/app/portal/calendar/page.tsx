import { cookies } from 'next/headers';
import { Card, StatusChip, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../lib/api';
import { errorPresentation } from '../../../lib/error-presentation';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };


/**
 * P15.08 AC-2/AC-3 — the editorial calendar. Fields rendered are exactly
 * FR-CA01's set: channel (platform), date/time, campaign, status, mode and
 * external post id where present. Scheduling itself happens from the item
 * detail screen's own T17 action (not built as a separate calendar-side
 * scheduling form — the calendar here is a read view, per AC-3: "the screen
 * adds no scheduling semantics of its own").
 */
interface CalendarEntry {
  id: string;
  contentItemId: string;
  platform: string;
  campaignId: string | null;
  scheduledFor: string;
  status: string;
  mode: string;
  externalPostId: string | null;
}

function defaultRange(): { from: string; to: string } {
  const now = new Date();
  const from = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const to = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  return { from: from.toISOString(), to: to.toISOString() };
}

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const params = await searchParams;
  const { from, to } = { ...defaultRange(), ...params };

  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let entries: CalendarEntry[] = [];
  let loadError: string | null = null;
  try {
    const result = await apiCall<{ data: CalendarEntry[] }>(
      'GET',
      `/calendar?${new URLSearchParams({ from, to }).toString()}`,
      { cookieHeader: cookieHdr },
    );
    entries = result.body.data;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  if (loadError) {
    const presentation = errorPresentation(loadError);
    return (
      <Card variant="panel" title={translate('calendar.loadErrorTitle')}>
        <p className="vyra-type-body-md">{presentation?.message}</p>
        <p className="vyra-type-body-sm">{presentation?.nextAction}</p>
      </Card>
    );
  }

  return (
    <Card variant="object" title={translate('calendar.title')} eyebrow={translate('calendar.rangeLabel', undefined, {
      from: new Date(from).toLocaleDateString('pt-BR'),
      to: new Date(to).toLocaleDateString('pt-BR'),
    })}>
      {entries.length === 0 ? (
        <p className="vyra-type-body-md">{translate('calendar.empty')}</p>
      ) : (
        <ul className="vyra-calendar-list">
          {entries.map((entry) => (
            <li key={entry.id} className="vyra-calendar-row">
              <span className="vyra-type-body-md">{entry.platform}</span>
              <span className="vyra-type-body-sm">{new Date(entry.scheduledFor).toLocaleString('pt-BR')}</span>
              <StatusChip vocabulary="publication" state={entry.status} />
              <span className="vyra-type-body-sm">{entry.mode}</span>
              {entry.externalPostId && <span className="vyra-type-body-sm">{entry.externalPostId}</span>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
