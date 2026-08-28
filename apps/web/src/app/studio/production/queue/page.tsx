import { cookies } from 'next/headers';
import { Card, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { RequeueForm } from './requeue-form';
import { ReconcileForm } from './reconcile-form';

/** P15.22/FF-17 — `GET /studio/queues` is `OPERATIONS_MANAGER`-only server-side (`packages/ui/src/shell/route-manifest.ts`'s narrower `studio-queue` entry). */
export const routeGuard = { access: 'authenticated', roles: ['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN'] };

interface QueueDepth {
  state: string;
  depth: number;
  oldestEnteredAt: string | null;
}

type SqsQueueMetrics =
  | { queue: string; available: true; depth: number; inFlight: number; dlqDepth: number }
  | { queue: string; available: false; reason: string };

/**
 * P15.13 AC-1 — all four `observability.md` §3 queue metrics, now real.
 * `GET /studio/queues` (`studio-ops.controller.ts`) provides depth/
 * oldest-age from the content-item view of the pipeline, and (ADR-0036)
 * depth/in-flight/DLQ-depth per raw SQS queue — `available: false` with a
 * reason for a queue not yet provisioned (`P17.06` provisions real
 * per-environment queues and has not shipped), never a fabricated number.
 */
export default async function StudioQueuePage() {
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let queues: QueueDepth[] = [];
  let sqsQueues: SqsQueueMetrics[] = [];
  let loadError: string | null = null;
  try {
    const result = await apiCall<{ data: QueueDepth[]; sqsQueues: SqsQueueMetrics[] }>('GET', '/studio/queues', {
      cookieHeader: cookieHdr,
    });
    queues = result.body.data.filter((q) => q.depth > 0);
    sqsQueues = result.body.sqsQueues;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  return (
    <div>
      <Card variant="object" title={translate('studioQueue.title')}>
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
      </Card>

      <Card variant="action" title={translate('studioQueue.requeueTitle')}>
        <RequeueForm />
      </Card>
      <Card variant="action" title={translate('studioQueue.reconcileTitle')}>
        <ReconcileForm />
      </Card>

      {sqsQueues.length > 0 && (
        <Card variant="panel" title={translate('studioQueue.sqsTitle')}>
          <ul className="vyra-sqs-queue-list">
            {sqsQueues.map((q) => (
              <li key={q.queue} className="vyra-sqs-queue-row">
                <span className="vyra-type-body-md">{q.queue}</span>
                {q.available ? (
                  <span className="vyra-type-body-sm">
                    {translate('studioQueue.sqsMetrics', undefined, {
                      depth: q.depth,
                      inFlight: q.inFlight,
                      dlq: q.dlqDepth,
                    })}
                  </span>
                ) : (
                  <span className="vyra-type-body-sm">{translate('studioQueue.sqsUnavailable', undefined, { reason: q.reason })}</span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
