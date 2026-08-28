import { cookies } from 'next/headers';
import { Card, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { TenantOptions, TenantSelect } from '../../../../components/tenant-picker';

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
 * P15.12 — knowledge sources, binding `GET /studio/knowledge-sources?
 * tenantId=` (`api-contracts.md` §4). `status` has no matching
 * `packages/ui` vocabulary (`KNOWLEDGE_STATUS`'s table uses
 * `uploaded|processing|indexed|partial|failed`, not the real
 * `knowledge_source.status` enum `received|parsing|chunking|embedding|
 * ready|failed|superseded`) — rendered as plain text, same choice
 * `twin/page.tsx` makes for voice-clone status.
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

  const tenantOptions = await TenantOptions(cookieHdr);

  let sources: KnowledgeSourceView[] = [];
  let loadError: string | null = null;
  if (params.tenantId) {
    try {
      const result = await apiCall<{ data: KnowledgeSourceView[] }>(
        'GET',
        `/studio/knowledge-sources?tenantId=${params.tenantId}`,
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
      ) : sources.length === 0 ? (
        <p className="vyra-type-body-md">{translate('studioKnowledge.empty')}</p>
      ) : (
        <ul className="vyra-knowledge-list">
          {sources.map((source) => (
            <li key={source.id} className="vyra-knowledge-row">
              <span className="vyra-type-body-md">{source.kind}</span>
              <span className="vyra-type-body-sm">{source.status}</span>
              <span className="vyra-type-body-sm">{source.declaredContentType}</span>
              {source.failureReason && <span className="vyra-type-body-sm">{source.failureReason}</span>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
