import { cookies } from 'next/headers';
import { translate } from '@vyra/ui';
import { ApiError } from '../../../lib/api';
import { errorPresentation } from '../../../lib/error-presentation';
import { fetchCalendarEntries, fetchConnectedChannels, fetchUnscheduledReadyItems } from '../../../lib/calendar-data';
import { CalendarView } from './calendar-view';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };

function visibleRange(view: string | undefined, date: string): { from: string; to: string } {
  const ref = new Date(`${date}T00:00:00Z`);
  if (view === 'agenda') {
    return { from: ref.toISOString(), to: new Date(ref.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString() };
  }
  if (view === 'week') {
    const start = new Date(ref);
    start.setUTCDate(start.getUTCDate() - start.getUTCDay() - 7);
    return { from: start.toISOString(), to: new Date(start.getTime() + 21 * 24 * 60 * 60 * 1000).toISOString() };
  }
  // month — six-week grid, generous padding either side.
  const start = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() - 1, 1));
  const end = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() + 2, 0));
  return { from: start.toISOString(), to: end.toISOString() };
}

/**
 * §27.1/§31.9 `portal-calendar`. Server component: real data, one round
 * trip each for entries/channels/unscheduled; `CalendarView` (client) owns
 * the interaction layer (drag, drawers, view switching).
 */
export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; date?: string }>;
}) {
  const params = await searchParams;
  const date = params.date ?? new Date().toISOString().slice(0, 10);
  const { from, to } = visibleRange(params.view, date);

  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  try {
    const [entries, channels, unscheduled] = await Promise.all([
      fetchCalendarEntries(cookieHdr, from, to),
      fetchConnectedChannels(cookieHdr),
      fetchUnscheduledReadyItems(cookieHdr),
    ]);
    return <CalendarView entries={entries} channels={channels} unscheduled={unscheduled} />;
  } catch (err) {
    const code = err instanceof ApiError ? err.problem.code : 'internal_error';
    const presentation = errorPresentation(code);
    return (
      <div>
        <h2 className="vyra-type-heading-lg">{translate('calendar.title')}</h2>
        <p className="vyra-type-body-md">{presentation?.message}</p>
        <p className="vyra-type-body-sm">{presentation?.nextAction}</p>
      </div>
    );
  }
}
