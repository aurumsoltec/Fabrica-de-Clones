import { cookies } from 'next/headers';
import { Card, translate, CONTENT_ITEM_STATE } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { QaForm } from './qa-form';

/** P15.22/FF-17 — mirrors `studio-qa`'s narrower role set (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['QA_REVIEWER', 'ADMIN', 'SUPER_ADMIN'] };

interface QueueDepth {
  state: string;
  depth: number;
  oldestEnteredAt: string | null;
}

/**
 * P15.14 AC-1 — the queue, binding `GET /studio/queues`
 * (`observability.md` §3, RISK-18 relief), filtered to the `QA` state: how
 * many items are awaiting a verdict and how long the oldest has waited. The
 * verdict submission itself (AC-2/AC-3/AC-4) is `QaForm`, wired to the real
 * T13/T14 route.
 */
export default async function StudioQaPage() {
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let qaQueue: QueueDepth | null = null;
  let loadError: string | null = null;
  try {
    const result = await apiCall<{ data: QueueDepth[] }>('GET', '/studio/queues', { cookieHeader: cookieHdr });
    qaQueue = result.body.data.find((q) => q.state === CONTENT_ITEM_STATE.qa) ?? null;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  return (
    <div>
      <Card variant="metric" title={translate('studioQa.title')}>
        {loadError ? (
          <div>
            <p className="vyra-type-body-md">{errorPresentation(loadError)?.message}</p>
            <p className="vyra-type-body-sm">{errorPresentation(loadError)?.nextAction}</p>
          </div>
        ) : !qaQueue || qaQueue.depth === 0 ? (
          <p className="vyra-type-body-md">{translate('studioQa.queueEmpty')}</p>
        ) : (
          <div>
            <p className="vyra-type-heading-md">{translate('studioQueue.depthLabel', undefined, { depth: qaQueue.depth })}</p>
            {qaQueue.oldestEnteredAt && (
              <p className="vyra-type-body-sm">
                {translate('studioQueue.oldestLabel', undefined, {
                  date: new Date(qaQueue.oldestEnteredAt).toLocaleString('pt-BR'),
                })}
              </p>
            )}
          </div>
        )}
      </Card>
      <Card variant="action" title={translate('studioQa.title')}>
        <QaForm />
      </Card>
    </div>
  );
}
