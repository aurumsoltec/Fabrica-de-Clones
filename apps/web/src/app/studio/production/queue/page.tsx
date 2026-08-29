import { cookies } from 'next/headers';
import { Card, Banner, translate } from '@vyra/ui';
import { STUDIO_QUEUE_NAMES, type StudioQueueName } from '@vyra/contracts';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { JobGrid, type StudioGenerationJob } from './job-grid';
import { ReconcileForm } from './reconcile-form';
import { DlqDetail } from './dlq-detail';

/** P15.22/FF-17 — `GET /studio/queues`/`GET /studio/generation-jobs` are `OPERATIONS_MANAGER`-only server-side. */
export const routeGuard = { access: 'authenticated', roles: ['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN'] };

interface QueueDepth {
  state: string;
  depth: number;
  oldestEnteredAt: string | null;
}

type SqsQueueMetrics =
  | { queue: string; available: true; depth: number; inFlight: number; dlqDepth: number }
  | { queue: string; available: false; reason: string };

/** PRD NFR-07 — oldest-message age above this is a review trigger (a fixed monitoring threshold, not tenant configuration). */
const NFR07_WARNING_SECONDS = 60;

type Severity = 'neutral' | 'warning' | 'danger';

function isStudioQueueName(value: string): value is StudioQueueName {
  return (STUDIO_QUEUE_NAMES as readonly string[]).includes(value);
}

function ageSeverity(oldestEnteredAt: string | null): Severity {
  if (!oldestEnteredAt) return 'neutral';
  const ageSeconds = (Date.now() - new Date(oldestEnteredAt).getTime()) / 1000;
  if (ageSeconds > NFR07_WARNING_SECONDS * 5) return 'danger';
  if (ageSeconds > NFR07_WARNING_SECONDS) return 'warning';
  return 'neutral';
}

/**
 * P22.05 — the generation queue console (§32.10). AC-7: no provider call —
 * every read here is `GET /studio/queues` (content-item + SQS depth) and
 * `GET /studio/generation-jobs` (ADR-0037), neither of which imports a
 * `packages/providers` port; reconciliation (not this screen) is what talks
 * to a provider.
 */
export default async function StudioQueuePage() {
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let queues: QueueDepth[] = [];
  let sqsQueues: SqsQueueMetrics[] = [];
  let jobs: StudioGenerationJob[] = [];
  let loadError: string | null = null;
  try {
    const [queuesResult, jobsResult] = await Promise.all([
      apiCall<{ data: QueueDepth[]; sqsQueues: SqsQueueMetrics[] }>('GET', '/studio/queues', { cookieHeader: cookieHdr }),
      apiCall<{ data: StudioGenerationJob[] }>('GET', '/studio/generation-jobs', { cookieHeader: cookieHdr }),
    ]);
    queues = queuesResult.body.data.filter((q) => q.depth > 0);
    sqsQueues = queuesResult.body.sqsQueues;
    jobs = jobsResult.body.data;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  const dlqNonEmpty = sqsQueues.some((q) => q.available && q.dlqDepth > 0);

  return (
    <div>
      <p className="vyra-type-body-sm">{translate('studioQueue.reconciliationNote')}</p>

      {loadError ? (
        <Banner scope="page" tone="error" message={`${errorPresentation(loadError)?.message} ${errorPresentation(loadError)?.nextAction}`} />
      ) : (
        <>
          <Card variant="object" title={translate('studioQueue.title')}>
            {queues.length === 0 ? (
              <p className="vyra-type-body-md">{translate('studioQueue.empty')}</p>
            ) : (
              <ul className="vyra-queue-list">
                {queues.map((q) => {
                  const severity = ageSeverity(q.oldestEnteredAt);
                  return (
                    <li key={q.state} className="vyra-queue-row" data-severity={severity}>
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
                  );
                })}
              </ul>
            )}
          </Card>

          <Card variant="panel" title={translate('jobGrid.caption')}>
            <JobGrid jobs={jobs} />
          </Card>

          <Card variant="action" title={translate('studioQueue.reconcileTitle')}>
            <ReconcileForm />
          </Card>

          {sqsQueues.length > 0 && (
            <Card variant="panel" title={translate('studioQueue.sqsTitle')}>
              {dlqNonEmpty && <Banner scope="region" tone="error" message={translate('studioQueue.dlqRunbookNote')} />}
              <ul className="vyra-sqs-queue-list">
                {sqsQueues.map((q) => (
                  <li key={q.queue} className="vyra-sqs-queue-row" data-severity={q.available && q.dlqDepth > 0 ? 'danger' : 'neutral'}>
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
                    {q.available && q.dlqDepth > 0 && isStudioQueueName(q.queue) && <DlqDetail queue={q.queue} />}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
