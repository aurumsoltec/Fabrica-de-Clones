import { cookies } from 'next/headers';
import { Card, translate, CONTENT_ITEM_STATE } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { getSession } from '../../../../lib/session';
import { QaForm } from './qa-form';
import { QaQueueList, type QaQueueItem } from './qa-queue-list';

/** P15.22/FF-17 — mirrors `studio-qa`'s narrower role set (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['QA_REVIEWER', 'ADMIN', 'SUPER_ADMIN'] };

interface QueueDepth {
  state: string;
  depth: number;
  oldestEnteredAt: string | null;
}

/**
 * P15.14 AC-1 — depth/oldest-age (`GET /studio/queues`, `observability.md`
 * §3, RISK-18 relief) plus the itemized projection (`GET /studio/qa-queue`,
 * ADR-0036, now carrying `claimedBy`/`claimedAt`, ADR-0037 P22.06 AC-6). The
 * verdict submission itself (AC-2/AC-3/AC-4) is wired to the real T13/T14
 * route; `QaQueueList` (the client half) wires claim/release and, once
 * claimed, the signed-URL media preview (AC-8) ahead of the verdict form.
 */
export default async function StudioQaPage() {
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let qaQueue: QueueDepth | null = null;
  let items: QaQueueItem[] = [];
  let loadError: string | null = null;
  try {
    const [depthResult, listResult] = await Promise.all([
      apiCall<{ data: QueueDepth[] }>('GET', '/studio/queues', { cookieHeader: cookieHdr }),
      apiCall<{ data: QaQueueItem[] }>('GET', '/studio/qa-queue', { cookieHeader: cookieHdr }),
    ]);
    qaQueue = depthResult.body.data.find((q) => q.state === CONTENT_ITEM_STATE.qa) ?? null;
    items = listResult.body.data;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }
  const session = await getSession();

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

      {items.length > 0 && session && (
        <Card variant="object" title={translate('studioQa.queueListTitle')}>
          <QaQueueList items={items} currentUserId={session.userId} />
        </Card>
      )}

      <Card variant="action" title={translate('studioQa.title')}>
        <QaForm />
      </Card>
    </div>
  );
}
