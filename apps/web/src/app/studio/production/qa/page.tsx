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

interface QaQueueItem {
  id: string;
  tenantId: string;
  campaignId: string | null;
  stateEnteredAt: string;
}

/** RISK-18 (P22.06 AC-7) — per-item queue age, so the throughput bottleneck is measured, not felt. */
function elapsedSince(iso: string): string {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min`;
  return `${Math.floor(seconds / 3600)} h`;
}

/**
 * P15.14 AC-1 — depth/oldest-age (`GET /studio/queues`, `observability.md`
 * §3, RISK-18 relief) plus the itemized projection (`GET /studio/qa-queue`,
 * ADR-0036): each item's id/tenantId, so a reviewer can carry them straight
 * into `QaForm` below rather than looking them up elsewhere. The verdict
 * submission itself (AC-2/AC-3/AC-4) is wired to the real T13/T14 route.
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

      {items.length > 0 && (
        <Card variant="object" title={translate('studioQa.queueListTitle')}>
          <ul className="vyra-qa-queue-list">
            {items.map((item) => (
              <li key={item.id} className="vyra-qa-queue-row">
                <span className="vyra-type-body-sm">{item.id}</span>
                <span className="vyra-type-body-sm">{item.tenantId}</span>
                {item.campaignId && (
                  <span className="vyra-type-body-sm">
                    {translate('studioQa.campaignLabel', undefined, { campaignId: item.campaignId })}
                  </span>
                )}
                <span className="vyra-type-body-sm">
                  {translate('studioQa.enteredAtLabel', undefined, {
                    date: new Date(item.stateEnteredAt).toLocaleString('pt-BR'),
                  })}
                </span>
                <span className="vyra-type-body-sm">
                  {translate('studioQa.queueAgeLabel', undefined, { age: elapsedSince(item.stateEnteredAt) })}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card variant="action" title={translate('studioQa.title')}>
        <QaForm />
      </Card>
    </div>
  );
}
