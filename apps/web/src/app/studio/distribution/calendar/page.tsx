import { cookies } from 'next/headers';
import { Card, StatusChip, TextInput, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';

/** P15.22/FF-17 — mirrors `STUDIO_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = {
  access: 'authenticated',
  roles: ['OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER', 'ADMIN', 'SUPER_ADMIN'],
};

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

/**
 * P15.16 — `GET /studio/calendar?tenantId=&from=&to=` (ADR-0036) is real:
 * the same `CalendarService.listInRange` as Portal's own `GET /calendar`,
 * with an explicit `tenantId` a role-gated Studio operator names.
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

  const lookupForm = (
    <form method="get" className="vyra-content-filter-form">
      <TextInput name="tenantId" label={translate('studioCalendar.tenantIdLabel')} defaultValue={params.tenantId ?? ''} required />
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="to" value={to} />
      <button type="submit" className="vyra-button vyra-button-secondary">
        {translate('studioCalendar.lookupSubmit')}
      </button>
    </form>
  );

  if (!params.tenantId) {
    return (
      <Card variant="panel" title={translate('studioCalendar.title')}>
        {lookupForm}
        <p className="vyra-type-body-md">{translate('studioCalendar.empty')}</p>
      </Card>
    );
  }

  let entries: CalendarEntry[] = [];
  let loadError: string | null = null;
  try {
    const query = new URLSearchParams({ tenantId: params.tenantId, from, to });
    const result = await apiCall<{ data: CalendarEntry[] }>('GET', `/studio/calendar?${query.toString()}`, {
      cookieHeader: cookieHdr,
    });
    entries = result.body.data;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  if (loadError) {
    const presentation = errorPresentation(loadError);
    return (
      <Card variant="panel" title={translate('calendar.loadErrorTitle')}>
        {lookupForm}
        <p className="vyra-type-body-md">{presentation?.message}</p>
        <p className="vyra-type-body-sm">{presentation?.nextAction}</p>
      </Card>
    );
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
      {lookupForm}
      {entries.length === 0 ? (
        <p className="vyra-type-body-md">{translate('studioCalendar.empty')}</p>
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
