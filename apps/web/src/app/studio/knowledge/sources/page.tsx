import { cookies } from 'next/headers';
import { Card, StatusChip, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { TenantOptions, TenantSelect } from '../../../../components/tenant-picker';
import { resolveStudioTenantId } from '../../../../lib/studio-scope';
import { readStudioClientScope } from '../../../../lib/session';
import { toClosedSetStatus } from '../../../../lib/knowledge-status';
import { KnowledgeUpload } from './knowledge-upload';
import { SourceChunksDrawer } from './source-chunks-drawer';

/** P15.22/FF-17 — `GET /studio/knowledge-sources?tenantId=` is `CONTENT_STRATEGIST`-only server-side (`packages/ui/src/shell/route-manifest.ts`'s narrower `studio-knowledge` entry). */
export const routeGuard = { access: 'authenticated', roles: ['CONTENT_STRATEGIST', 'ADMIN', 'SUPER_ADMIN'] };

interface KnowledgeSourceView {
  id: string;
  kind: string;
  origin: string;
  status: string;
  declaredContentType: string;
  declaredByteSize: number;
  failureReason: string | null;
  updatedAt: string;
}

/**
 * P22.04 — the knowledge source grid (§32.6). `GET /studio/knowledge-
 * sources?tenantId=` is already single-tenant-scoped (RLS-enforced,
 * `test/db/ff-05.test.mjs`) — AC-2's "owning tenant visible" is the screen
 * stating which client this is (the picker's own selection), and no
 * cross-tenant row can reach this response by construction.
 *
 * Studio-side upload (`KnowledgeUpload`) and the per-source chunk-preview
 * drawer (`SourceChunksDrawer`) are now wired, over the additive
 * `POST /studio/knowledge-sources/upload-url`, `POST /studio/knowledge-
 * sources` and `GET /studio/knowledge-sources/{id}/chunks` routes (ADR-0037
 * P22.04 AC-3/AC-4) — the same P9 upload+register contract and pipeline,
 * never a second one.
 */
export default async function StudioKnowledgeSourcesPage({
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
  const tenantId = resolveStudioTenantId(params.tenantId, await readStudioClientScope());

  const tenantOptions = await TenantOptions(cookieHdr);
  const tenantName = tenantOptions.find((t) => t.value === tenantId)?.label;

  let sources: KnowledgeSourceView[] = [];
  let loadError: string | null = null;
  if (tenantId) {
    try {
      const result = await apiCall<{ data: KnowledgeSourceView[] }>(
        'GET',
        `/studio/knowledge-sources?tenantId=${tenantId}`,
        { cookieHeader: cookieHdr },
      );
      sources = result.body.data;
    } catch (err) {
      loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
    }
  }

  return (
    <Card variant="object" title={translate('studioKnowledge.title')}>
      <form method="get" className="vyra-content-filter-form">
        <TenantSelect options={tenantOptions} defaultValue={tenantId} />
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
      ) : (
        <>
          <p className="vyra-type-body-sm" data-testid="knowledge-owning-tenant">
            {translate('studioKnowledge.owningTenant', undefined, { tenant: tenantName ?? tenantId })}
          </p>

          <KnowledgeUpload tenantId={tenantId} />

          {sources.length === 0 ? (
            <p className="vyra-type-body-md">{translate('studioKnowledge.empty')}</p>
          ) : (
            <ul className="vyra-knowledge-list">
              {sources.map((source) => {
                const realStatus = source.status;
                return (
                  <li key={source.id} className="vyra-knowledge-row">
                    <span className="vyra-type-body-md">{source.kind}</span>
                    <StatusChip vocabulary="knowledge" state={toClosedSetStatus(realStatus)} />
                    <span className="vyra-type-mono-sm">{realStatus}</span>
                    <span className="vyra-type-body-sm">{source.declaredContentType}</span>
                    {source.failureReason && <span className="vyra-type-body-sm">{source.failureReason}</span>}
                    <SourceChunksDrawer tenantId={tenantId} sourceId={source.id} status={realStatus} />
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}
