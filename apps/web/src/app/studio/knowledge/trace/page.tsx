import { cookies } from 'next/headers';
import { Card, TextInput, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';

/** P15.22/FF-17 — mirrors `STUDIO_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = {
  access: 'authenticated',
  roles: ['OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER', 'ADMIN', 'SUPER_ADMIN'],
};

interface RetrievedChunkView {
  chunkId: string;
  text: string | null;
  ordinal: number | null;
  sourceId: string | null;
  score: number;
}

interface RetrievalTraceDetail {
  id: string;
  contentItemId: string | null;
  query: string;
  chunks: RetrievedChunkView[];
  retrievedAt: string;
}

/**
 * P15.12 — `GET /studio/retrieval-traces/{id}?tenantId=` (ADR-0036) is real:
 * a thin projection over `retrieval_trace` + `knowledge_chunk`, tenant-
 * filtered in SQL. No `GET /studio/retrieval-traces` list exists, so the
 * trace id is looked up explicitly.
 */
export default async function StudioKnowledgeTracePage({
  searchParams,
}: {
  searchParams: Promise<{ tenantId?: string; traceId?: string; chunkId?: string }>;
}) {
  const params = await searchParams;
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let trace: RetrievalTraceDetail | null = null;
  let loadError: string | null = null;
  if (params.tenantId && params.traceId) {
    try {
      const query = new URLSearchParams({ tenantId: params.tenantId });
      const result = await apiCall<RetrievalTraceDetail>(
        'GET',
        `/studio/retrieval-traces/${params.traceId}?${query.toString()}`,
        { cookieHeader: cookieHdr },
      );
      trace = result.body;
    } catch (err) {
      loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
    }
  }

  return (
    <Card variant="panel" title={translate('studioKnowledgeTrace.title')}>
      <form method="get" className="vyra-content-filter-form">
        <TextInput name="tenantId" label={translate('studioKnowledgeTrace.tenantIdLabel')} defaultValue={params.tenantId ?? ''} required />
        <TextInput name="traceId" label={translate('studioKnowledgeTrace.traceIdLabel')} defaultValue={params.traceId ?? ''} required />
        <button type="submit" className="vyra-button vyra-button-secondary">
          {translate('studioKnowledgeTrace.lookupSubmit')}
        </button>
      </form>

      {loadError ? (
        <div>
          <p className="vyra-type-body-md">{errorPresentation(loadError)?.message}</p>
          <p className="vyra-type-body-sm">{errorPresentation(loadError)?.nextAction}</p>
        </div>
      ) : !trace ? (
        <p className="vyra-type-body-md">{translate('studioKnowledgeTrace.empty')}</p>
      ) : (
        <div>
          <p className="vyra-type-body-sm">{translate('studioKnowledgeTrace.queryLabel', undefined, { query: trace.query })}</p>
          <p className="vyra-type-body-sm">
            {translate('studioKnowledgeTrace.retrievedAtLabel', undefined, {
              retrievedAt: new Date(trace.retrievedAt).toLocaleString('pt-BR'),
            })}
          </p>
          <h3 className="vyra-type-heading-sm">{translate('studioKnowledgeTrace.chunksTitle')}</h3>
          <ul className="vyra-retrieved-chunk-list">
            {trace.chunks.map((chunk) => (
              <li
                key={chunk.chunkId}
                className="vyra-retrieved-chunk-row"
                data-highlighted={chunk.chunkId === params.chunkId || undefined}
              >
                <span className="vyra-type-body-sm">{chunk.score.toFixed(3)}</span>
                <span className="vyra-type-body-md">
                  {chunk.text ?? translate('studioKnowledgeTrace.chunkDeleted')}
                </span>
                {/* AC-5 — "its source": no chunk-level source name is contracted (only sourceId,
                    ADR-0036's retrieval-trace read), so this links to the source grid rather than
                    fabricating a name. Absent entirely when the source was deleted (AC-6). */}
                {chunk.sourceId && (
                  <a className="vyra-type-body-sm" href={`/studio/knowledge/sources?tenantId=${params.tenantId}`}>
                    {translate('studioKnowledgeTrace.viewSource')}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
