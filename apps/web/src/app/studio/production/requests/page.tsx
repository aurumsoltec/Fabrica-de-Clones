import { cookies } from 'next/headers';
import { Card, Select, translate, CONTENT_ITEM_STATES, CONTENT_ITEM_STATE } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { TenantOptions, TenantSelect } from '../../../../components/tenant-picker';
import { resolveStudioTenantId } from '../../../../lib/studio-scope';
import { readStudioClientScope } from '../../../../lib/session';
import { RetryIngestionForm } from './retry-ingestion-form';
import { RequestsGrid, type RequestRow } from './requests-grid';

/** P15.22/FF-17 — `GET /studio/content-items` and T11c are `OPERATIONS_MANAGER`-only server-side (`packages/ui/src/shell/route-manifest.ts`'s narrower `studio-requests` entry). */
export const routeGuard = { access: 'authenticated', roles: ['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN'] };

interface StudioContentItemView {
  id: string;
  requestId: string;
  state: string;
  campaignId: string | null;
  updatedAt: string;
}

interface StudioContentRequestView {
  id: string;
  objective: string;
  channel: string;
  subject: string | null;
  campaignId: string | null;
  references: readonly string[];
  guidance: string | null;
  format: string | null;
  priority: string | null;
  desiredDate: string | null;
  createdAt: string;
}

/**
 * P22.09 AC-3 — request/briefing oversight (§32.4), over the `P19.03`
 * `DataGrid` + a drawer (`RequestsGrid`) rather than two disconnected flat
 * lists. Each row merges `GET /studio/content-items`'s state (the pipeline
 * stage, joined by `requestId`) with `GET /studio/content-requests`'s full
 * briefing fields — both already real reads, just never combined before.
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
  const tenantId = resolveStudioTenantId(params.tenantId, await readStudioClientScope());

  const tenantOptions = await TenantOptions(cookieHdr);

  let items: StudioContentItemView[] = [];
  let requests: StudioContentRequestView[] = [];
  let loadError: string | null = null;
  if (tenantId) {
    const query = new URLSearchParams({ tenantId, state: params.state ?? CONTENT_ITEM_STATE.requested });
    try {
      const [itemsResult, requestsResult] = await Promise.all([
        apiCall<{ data: StudioContentItemView[] }>('GET', `/studio/content-items?${query.toString()}`, { cookieHeader: cookieHdr }),
        apiCall<{ data: StudioContentRequestView[] }>('GET', `/studio/content-requests?tenantId=${tenantId}&limit=100`, { cookieHeader: cookieHdr }),
      ]);
      items = itemsResult.body.data;
      requests = requestsResult.body.data;
    } catch (err) {
      loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
    }
  }

  const requestById = new Map(requests.map((r) => [r.id, r]));
  const rows: RequestRow[] = items
    .map((item) => {
      const request = requestById.get(item.requestId);
      if (!request) return null;
      return {
        id: item.id,
        state: item.state,
        objective: request.objective,
        channel: request.channel,
        subject: request.subject,
        campaignId: request.campaignId,
        references: request.references,
        guidance: request.guidance,
        format: request.format,
        priority: request.priority,
        desiredDate: request.desiredDate,
        createdAt: request.createdAt,
      };
    })
    .filter((r): r is RequestRow => r !== null);

  return (
    <div>
      <Card variant="object" title={translate('studioRequests.title')}>
        <form method="get" className="vyra-content-filter-form">
          <TenantSelect options={tenantOptions} defaultValue={tenantId} />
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

        {!tenantId ? (
          <p className="vyra-type-body-md">{translate('studioRequests.selectTenant')}</p>
        ) : items.length === 0 ? (
          <p className="vyra-type-body-md">{translate('studioRequests.empty')}</p>
        ) : (
          <RequestsGrid rows={rows} />
        )}
      </Card>

      <Card variant="action" title={translate('studioRequests.retryIngestionTitle')}>
        <RetryIngestionForm />
      </Card>
    </div>
  );
}
