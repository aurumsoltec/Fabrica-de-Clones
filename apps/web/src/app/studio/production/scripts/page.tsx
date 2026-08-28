import { cookies } from 'next/headers';
import { Card, Banner, StatusChip, translate, CONTENT_ITEM_STATE } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { TenantOptions, TenantSelect } from '../../../../components/tenant-picker';

/** P15.22/FF-17 — `GET /studio/content-items` is `OPERATIONS_MANAGER`-only server-side (`packages/ui/src/shell/route-manifest.ts`'s narrower `studio-script` entry). */
export const routeGuard = { access: 'authenticated', roles: ['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN'] };

interface StudioContentItemView {
  id: string;
  state: string;
  currentScriptId: string | null;
  updatedAt: string;
}

/**
 * P15.15 — degraded but real. Which items sit in `SCRIPTING`/
 * `SCRIPT_REVIEW` binds to the real `GET /studio/content-items?tenantId=&
 * state=` (`api-contracts.md` §4). Reading the script *text* itself does
 * not: no route anywhere in `api-contracts.md` returns script content, a
 * retrieval trace, or a prompt-version — `ContentItemView` carries only
 * `currentScriptId`, an id with nothing to read it by (same gap
 * `script-approval.tsx` discloses on the Portal side).
 */
export default async function StudioScriptsPage({
  searchParams,
}: {
  searchParams: Promise<{ tenantId?: string }>;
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
    const query = new URLSearchParams({ tenantId: params.tenantId, state: CONTENT_ITEM_STATE.scriptReview });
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
    <Card variant="object" title={translate('studioScripts.title')}>
      <Banner scope="page" tone="warning" message={translate('studioScripts.contentUnavailable')} />

      <form method="get" className="vyra-content-filter-form">
        <TenantSelect options={tenantOptions} defaultValue={params.tenantId} />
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
        <p className="vyra-type-body-md">{translate('studioScripts.empty')}</p>
      ) : (
        <ul className="vyra-content-list">
          {items.map((item) => (
            <li key={item.id} className="vyra-content-row">
              <StatusChip vocabulary="contentItem" state={item.state} />
              <span className="vyra-type-body-sm">{item.currentScriptId}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
