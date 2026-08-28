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

interface ScriptDetail {
  versionNumber: number;
  body: string;
  wordCount: number;
}

/**
 * P15.15 — real. Which items sit in `SCRIPT_REVIEW` binds to `GET /studio/
 * content-items?tenantId=&state=` (`api-contracts.md` §4); selecting one
 * reads its script text via `GET /studio/content-items/{id}/script?tenantId=`
 * (ADR-0036) — the Studio-side counterpart of the Portal script read.
 */
export default async function StudioScriptsPage({
  searchParams,
}: {
  searchParams: Promise<{ tenantId?: string; scriptItemId?: string }>;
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

  let script: ScriptDetail | null = null;
  let scriptError: string | null = null;
  if (params.tenantId && params.scriptItemId) {
    try {
      const query = new URLSearchParams({ tenantId: params.tenantId });
      const result = await apiCall<ScriptDetail>(
        'GET',
        `/studio/content-items/${params.scriptItemId}/script?${query.toString()}`,
        { cookieHeader: cookieHdr },
      );
      script = result.body;
    } catch {
      scriptError = translate('studioScripts.scriptLoadError');
    }
  }

  return (
    <div>
      <Card variant="object" title={translate('studioScripts.title')}>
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
                <a
                  className="vyra-type-body-sm"
                  href={`?${new URLSearchParams({ tenantId: params.tenantId!, scriptItemId: item.id }).toString()}`}
                >
                  {translate('studioScripts.viewScript')}
                </a>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {(script || scriptError) && (
        <Card variant="panel" title={translate('studioScripts.viewScript')}>
          {scriptError ? (
            <Banner scope="region" tone="error" message={scriptError} />
          ) : (
            script && (
              <>
                <p className="vyra-type-body-sm">
                  {translate('studioScripts.versionLabel', undefined, {
                    version: script.versionNumber,
                    wordCount: script.wordCount,
                  })}
                </p>
                <p className="vyra-type-body-md vyra-script-body">{script.body}</p>
              </>
            )
          )}
        </Card>
      )}
    </div>
  );
}
