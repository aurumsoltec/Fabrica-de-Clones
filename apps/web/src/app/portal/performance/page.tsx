import { cookies } from 'next/headers';
import { EmptyState, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../lib/api';
import { errorPresentation } from '../../../lib/error-presentation';
import { fetchAllPerformanceEntries } from '../../../lib/performance-data';
import { PUBLISHED } from '../../../lib/content-item-states';
import { PerformanceView } from './performance-view';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };

/**
 * §29.1/§31.11 `portal-performance`. AC-2 — `GET /performance` is the only
 * call this screen ever makes (plus, only for the first-run/absent-by-design
 * distinction below, `GET /content-items?state=PUBLISHED&limit=1`) — both
 * are snapshot/read routes, never a provider call (`FF-16`).
 */
export default async function PerformancePage() {
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let allEntries: Awaited<ReturnType<typeof fetchAllPerformanceEntries>> = [];
  let loadError: string | null = null;
  try {
    allEntries = await fetchAllPerformanceEntries(cookieHdr);
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  if (loadError) {
    const presentation = errorPresentation(loadError);
    return (
      <div>
        <h2 className="vyra-type-heading-lg">{translate('performance.title')}</h2>
        <p className="vyra-type-body-md">{presentation?.message}</p>
        <p className="vyra-type-body-sm">{presentation?.nextAction}</p>
      </div>
    );
  }

  if (allEntries.length === 0) {
    let everPublished = false;
    try {
      const result = await apiCall<{ data: unknown[] }>('GET', `/content-items?state=${PUBLISHED}&limit=1`, { cookieHeader: cookieHdr });
      everPublished = result.body.data.length > 0;
    } catch {
      everPublished = false;
    }

    if (!everPublished) {
      return (
        <EmptyState
          kind="first-run"
          title={translate('performance.firstRunTitle')}
          body={translate('performance.firstRunBody')}
          primaryAction={
            <a href="/portal/content" className="vyra-button vyra-button-primary">
              {translate('pipeline.viewBoard')}
            </a>
          }
        />
      );
    }

    return (
      <EmptyState
        kind="absent-by-design"
        title={translate('performance.collectionPendingTitle')}
        body={translate('performance.collectionPendingBody')}
      />
    );
  }

  const snapshotAt = allEntries.reduce<string | null>(
    (latest, e) => (latest === null || e.capturedAt > latest ? e.capturedAt : latest),
    null,
  );

  return (
    <div>
      <h2 className="vyra-type-heading-lg">{translate('performance.title')}</h2>
      <PerformanceView allEntries={allEntries} snapshotAt={snapshotAt} />
    </div>
  );
}
