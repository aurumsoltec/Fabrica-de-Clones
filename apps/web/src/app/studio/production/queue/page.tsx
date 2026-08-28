import { cookies } from 'next/headers';
import { Card, Banner, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';

/** P15.22/FF-17 — `GET /studio/queues` is `OPERATIONS_MANAGER`-only server-side (`packages/ui/src/shell/route-manifest.ts`'s narrower `studio-queue` entry). */
export const routeGuard = { access: 'authenticated', roles: ['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN'] };

interface QueueDepth {
  state: string;
  depth: number;
  oldestEnteredAt: string | null;
}

/**
 * P15.13 AC-1 — degraded but real. `observability.md` §3 names four queue
 * metrics: depth, oldest-message age, in-flight, DLQ depth. `GET /studio/
 * queues` (`studio-ops.controller.ts`) provides the first two, read over
 * the content-item view of the pipeline. The other two are genuinely raw
 * SQS attributes (`ApproximateNumberOfMessagesNotVisible`, the DLQ's own
 * `ApproximateNumberOfMessages` — both reachable via `packages/database`'s
 * already-built `getQueueAttributes`) — but `apps/api` holds no SQS client
 * or AWS credentials today; wiring one in for the first time is a
 * production-AWS/infrastructure decision this session is not authorized to
 * make unilaterally, not a contract-gap close.
 *
 * AC-2 also names `POST /studio/content-items/{id}/requeue` and `POST
 * /studio/generation-attempts/{id}/reconcile`. Neither is implemented:
 * "requeue" has no existing semantics anywhere in this codebase to bind to
 * (inventing them would be a new resource, NG4), and the only real
 * reconciliation logic lives in `apps/worker-media`
 * (`render-reconciler.ts`), unreachable from `apps/api` under
 * `architecture.md` §2.2's fixed per-process package set.
 */
export default async function StudioQueuePage() {
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let queues: QueueDepth[] = [];
  let loadError: string | null = null;
  try {
    const result = await apiCall<{ data: QueueDepth[] }>('GET', '/studio/queues', { cookieHeader: cookieHdr });
    queues = result.body.data.filter((q) => q.depth > 0);
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  return (
    <Card variant="object" title={translate('studioQueue.title')}>
      <Banner scope="page" tone="warning" message={translate('studioQueue.metricsGap')} />
      {loadError ? (
        <div>
          <p className="vyra-type-body-md">{errorPresentation(loadError)?.message}</p>
          <p className="vyra-type-body-sm">{errorPresentation(loadError)?.nextAction}</p>
        </div>
      ) : queues.length === 0 ? (
        <p className="vyra-type-body-md">{translate('studioQueue.empty')}</p>
      ) : (
        <ul className="vyra-queue-list">
          {queues.map((q) => (
            <li key={q.state} className="vyra-queue-row">
              <span className="vyra-type-body-md">{q.state}</span>
              <span className="vyra-type-body-sm">{translate('studioQueue.depthLabel', undefined, { depth: q.depth })}</span>
              {q.oldestEnteredAt && (
                <span className="vyra-type-body-sm">
                  {translate('studioQueue.oldestLabel', undefined, {
                    date: new Date(q.oldestEnteredAt).toLocaleString('pt-BR'),
                  })}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <Banner scope="region" tone="warning" message={translate('studioQueue.actionsGap')} />
    </Card>
  );
}
