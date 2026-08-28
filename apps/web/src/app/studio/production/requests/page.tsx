import { cookies } from 'next/headers';
import { Card, Select, StatusChip, translate, CONTENT_ITEM_STATES, CONTENT_ITEM_STATE } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { TenantOptions, TenantSelect } from '../../../../components/tenant-picker';
import { RetryIngestionForm } from './retry-ingestion-form';

/** P15.22/FF-17 — `GET /studio/content-items` and T11c are `OPERATIONS_MANAGER`-only server-side (`packages/ui/src/shell/route-manifest.ts`'s narrower `studio-requests` entry). */
export const routeGuard = { access: 'authenticated', roles: ['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN'] };

interface StudioContentItemView {
  id: string;
  state: string;
  campaignId: string | null;
  updatedAt: string;
}

/**
 * P15.15 — request/intake oversight. `content_request` and its
 * `content_item` are created together by T01 (`workflows-state-machines.md`)
 * — this screen is the content-item view of that pipeline stage
 * (`REQUESTED`/`BRIEFING`), binding `GET /studio/content-items?tenantId=&
 * state=` (`api-contracts.md` §4); no separate Studio content-request
 * listing route is contracted.
 */
export default async function StudioRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ tenantId?: string; state?: string }>;
}) {
  const params = await searchParams;
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  const tenantOptions = await TenantOptions(cookieHdr);

  let items: StudioContentItemView[] = [];
  let loadError: string | null = null;
  if (params.tenantId) {
    const query = new URLSearchParams({ tenantId: params.tenantId, state: params.state ?? CONTENT_ITEM_STATE.requested });
    try {
      const result = await apiCall<{ data: StudioContentItemView[] }>('GET', `/studio/content-items?${query.toString()}`, {
        cookieHeader: cookieHdr,
      });
      items = result.body.data;
    } catch (err) {
      loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
    }
  }

  return (
    <div>
      <Card variant="object" title={translate('studioRequests.title')}>
        <form method="get" className="vyra-content-filter-form">
          <TenantSelect options={tenantOptions} defaultValue={params.tenantId} />
          <Select
            name="state"
            label={translate('contentTracking.filterState')}
            defaultValue={params.state ?? CONTENT_ITEM_STATE.requested}
            options={CONTENT_ITEM_STATES.map((s) => ({ value: s, label: s }))}
          />
          <button type="submit" className="vyra-button vyra-button-secondary">
            {translate('contentTracking.applyFilter')}
          </button>
        </form>

        {loadError && (
          <div>
            <p className="vyra-type-body-md">{errorPresentation(loadError)?.message}</p>
            <p className="vyra-type-body-sm">{errorPresentation(loadError)?.nextAction}</p>
          </div>
        )}

        {!params.tenantId ? (
          <p className="vyra-type-body-md">{translate('studioRequests.selectTenant')}</p>
        ) : items.length === 0 ? (
          <p className="vyra-type-body-md">{translate('studioRequests.empty')}</p>
        ) : (
          <ul className="vyra-content-list">
            {items.map((item) => (
              <li key={item.id} className="vyra-content-row">
                <StatusChip vocabulary="contentItem" state={item.state} />
                <span className="vyra-type-body-sm">{new Date(item.updatedAt).toLocaleString('pt-BR')}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card variant="action" title={translate('studioRequests.retryIngestionTitle')}>
        <RetryIngestionForm />
      </Card>
    </div>
  );
}
