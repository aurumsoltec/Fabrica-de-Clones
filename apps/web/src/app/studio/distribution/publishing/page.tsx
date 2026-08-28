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
 * P15.16 — a publishing-status framing of the same real data as
 * `/studio/distribution/calendar` (`GET /studio/calendar`, ADR-0036): never
 * a second copy of the read logic, just a different sort — failed and
 * in-flight publications first, since that's what an operator opens this
 * screen to act on.
 */
export default async function StudioPublishingPage({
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
      <TextInput name="tenantId" label={translate('studioPublishing.tenantIdLabel')} defaultValue={params.tenantId ?? ''} required />
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="to" value={to} />
      <button type="submit" className="vyra-button vyra-button-secondary">
        {translate('studioPublishing.lookupSubmit')}
      </button>
    </form>
  );

  if (!params.tenantId) {
    return (
      <Card variant="panel" title={translate('studioPublishing.title')}>
        {lookupForm}
        <p className="vyra-type-body-md">{translate('studioPublishing.empty')}</p>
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

  const STATUS_PRIORITY: Record<string, number> = { failed: 0, publishing: 1, scheduled: 2, published: 3, cancelled: 4 };
  const sorted = [...entries].sort((a, b) => {
    const p = (STATUS_PRIORITY[a.status] ?? 9) - (STATUS_PRIORITY[b.status] ?? 9);
    return p !== 0 ? p : a.scheduledFor.localeCompare(b.scheduledFor);
  });

  return (
    <Card variant="object" title={translate('studioPublishing.title')}>
      {lookupForm}
      {sorted.length === 0 ? (
        <p className="vyra-type-body-md">{translate('studioPublishing.empty')}</p>
      ) : (
        <ul className="vyra-calendar-list">
          {sorted.map((entry) => (
            <li key={entry.id} className="vyra-calendar-row">
              <StatusChip vocabulary="publication" state={entry.status} />
              <span className="vyra-type-body-md">{entry.platform}</span>
              <span className="vyra-type-body-sm">{new Date(entry.scheduledFor).toLocaleString('pt-BR')}</span>
              {entry.externalPostId && <span className="vyra-type-body-sm">{entry.externalPostId}</span>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
