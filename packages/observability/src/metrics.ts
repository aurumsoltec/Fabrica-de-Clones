/**
 * Metric emitters (P16.01) — `observability.md` §3's thirteen metric
 * domains, plus the four signals earlier stories deferred here:
 * model routing decisions (`P10.03` AC-5), outbox relay lag (`P7.02` AC-4),
 * reconciliation loop lag / stuck-item counts (`P7.07` AC-4), and queue
 * oldest-message age (`P7.03` AC-4, folded into the `queues` domain below).
 *
 * `METRIC_CATALOG` is the **single source of truth** (AC-5): every metric
 * name is declared once here, `emitMetric` refuses an undeclared name, and
 * `P16.02`'s alarms and `P16.08`'s dashboards are checked against this same
 * list rather than typing the name a second time.
 *
 * Emission uses CloudWatch's Embedded Metric Format (EMF): a structured JSON
 * line written to stdout, which the CloudWatch Logs agent extracts into real
 * metrics with zero SDK calls and zero network I/O at emission time — the
 * same reason the logger itself is a plain `sink`, and why this stays
 * CI-safe (FF-08: no billable/live call, not even to AWS) and dependency-free
 * (`architecture.md` §2.2: this package depends on `@vyra/contracts` only).
 */

export type MetricUnit = 'Count' | 'Milliseconds' | 'Seconds' | 'None';

export const METRIC_DOMAINS = [
  'api',
  'queues',
  'generation',
  'ingestion',
  'qa',
  'providers',
  'usage',
  'cost',
  'publication',
  'knowledge',
  'identity',
  'auth',
  'outbox',
  'reconciliation',
  'routing',
  'security',
] as const;
export type MetricDomain = (typeof METRIC_DOMAINS)[number];

export interface MetricDefinition {
  /** Dot-namespaced, stable identifier — never renamed once an alarm/dashboard references it. */
  readonly name: string;
  readonly domain: MetricDomain;
  readonly unit: MetricUnit;
  /** Dimension names this metric may carry. `tenantId`, when present, is always the opaque UUID (AC-4). */
  readonly dimensions: readonly string[];
  readonly description: string;
}

function metric(
  name: string,
  domain: MetricDomain,
  unit: MetricUnit,
  dimensions: readonly string[],
  description: string,
): MetricDefinition {
  return { name, domain, unit, dimensions, description };
}

/**
 * `observability.md` §3, one row per domain, verbatim. Nothing here is
 * invented beyond that table (AC-1) plus the four named deferrals (AC-2, AC-3).
 */
export const METRIC_CATALOG: readonly MetricDefinition[] = [
  // API — request rate, error rate by code, P50/P95/P99 latency by route class.
  metric('api.request.count', 'api', 'Count', ['tenantId', 'routeClass'], 'API request rate.'),
  metric('api.request.error.count', 'api', 'Count', ['tenantId', 'routeClass', 'statusCode'], 'API error rate by status code.'),
  metric('api.request.duration_ms', 'api', 'Milliseconds', ['tenantId', 'routeClass'], 'API latency by route class (P50/P95/P99 computed at query time).'),

  // Queues — depth, oldest-message age, in-flight, DLQ depth, receive count distribution.
  metric('queue.depth', 'queues', 'Count', ['queue'], 'Approximate visible messages.'),
  metric('queue.oldest_message_age_seconds', 'queues', 'Seconds', ['queue'], 'Age of the oldest visible message (P7.03 AC-4).'),
  metric('queue.in_flight', 'queues', 'Count', ['queue'], 'Messages currently in flight (not visible).'),
  metric('queue.dlq_depth', 'queues', 'Count', ['queue'], 'Approximate messages in the queue\'s DLQ.'),
  metric('queue.receive_count', 'queues', 'Count', ['queue'], 'Per-message receive count distribution (redelivery pressure).'),

  // Generation — attempts started/succeeded/failed by kind, duration, failure class distribution.
  metric('generation.attempt.started.count', 'generation', 'Count', ['tenantId', 'kind'], 'Generation attempts started, by kind.'),
  metric('generation.attempt.succeeded.count', 'generation', 'Count', ['tenantId', 'kind'], 'Generation attempts that reached a completed billable generation (T11).'),
  metric('generation.attempt.failed.count', 'generation', 'Count', ['tenantId', 'kind', 'failureClass'], 'Generation attempts that reached FAILED (T12), by failure class.'),
  metric('generation.attempt.duration_ms', 'generation', 'Milliseconds', ['tenantId', 'kind'], 'Wall time from submission to terminal state.'),

  // Ingestion — pending, retrying, succeeded, failed; committed-without-asset count.
  metric('ingestion.pending.count', 'ingestion', 'Count', ['tenantId'], 'Attempts in INGESTING, not yet retried.'),
  metric('ingestion.retrying.count', 'ingestion', 'Count', ['tenantId'], 'Attempts in INGESTING under retry.'),
  metric('ingestion.succeeded.count', 'ingestion', 'Count', ['tenantId'], 'Attempts that reached QA via T11a.'),
  metric('ingestion.failed.count', 'ingestion', 'Count', ['tenantId'], 'Attempts that exhausted the retry budget (T11b).'),
  metric('ingestion.committed_without_asset.count', 'ingestion', 'Count', ['tenantId'], 'RISK-19 — a committed generation with no ingested asset yet (age tracked by the alarm window).'),

  // QA — queue depth, oldest age, pass/fail rate, reviewer throughput.
  metric('qa.queue_depth', 'qa', 'Count', ['tenantId'], 'Items awaiting a QA verdict.'),
  metric('qa.queue_oldest_age_seconds', 'qa', 'Seconds', ['tenantId'], 'Age of the oldest item awaiting QA (RISK-18).'),
  metric('qa.verdict.count', 'qa', 'Count', ['tenantId', 'verdict'], 'QA verdicts recorded, pass/fail.'),
  metric('qa.reviewer_throughput.count', 'qa', 'Count', ['tenantId', 'reviewerId'], 'Verdicts recorded per reviewer (opaque UUID, never a name).'),

  // Providers — call rate, latency, error class, retry count, breaker state, rate-limit hits.
  metric('provider.call.count', 'providers', 'Count', ['vendor'], 'Provider calls attempted.'),
  metric('provider.call.duration_ms', 'providers', 'Milliseconds', ['vendor'], 'Provider call latency.'),
  metric('provider.call.error.count', 'providers', 'Count', ['vendor', 'errorClass'], 'Provider call failures by error class.'),
  metric('provider.retry.count', 'providers', 'Count', ['vendor'], 'Retries attempted by the resilience framework.'),
  metric('provider.breaker.state', 'providers', 'Count', ['vendor', 'state'], 'Breaker state transitions (closed/open/half_open).'),
  metric('provider.rate_limit_hit.count', 'providers', 'Count', ['vendor'], 'Provider-reported rate-limit responses.'),
  metric('provider.balance.amount_micros', 'providers', 'None', ['vendor', 'kind'], 'P16.05 — the last-synced account balance, in micros. web_studio/api kinds never summed (GATE-HG03).'),
  metric('provider.balance.depleted', 'providers', 'Count', ['vendor', 'kind'], 'P16.05 — 1 when the last sync observed the balance at or below its configured threshold, else 0. The "Provider low balance" alarm (observability.md §4) fires on this.'),

  // Usage — reservations held, commits, releases, adjustments.
  metric('usage.reservation.held.count', 'usage', 'Count', ['tenantId'], 'Reservations acquired (T08).'),
  metric('usage.commit.count', 'usage', 'Count', ['tenantId'], 'Ledger commits (T11).'),
  metric('usage.release.count', 'usage', 'Count', ['tenantId'], 'Reservation releases (T12/T21/T22).'),
  metric('usage.adjustment.count', 'usage', 'Count', ['tenantId'], 'Manual ledger adjustments.'),
  metric('usage.commit_violation.count', 'usage', 'Count', [], 'observability.md §4 "Usage commit constraint violation rate" — a usage_commit_once unique-index violation, which indicates retry pathology (FF-07).'),

  // Cost — provider cost per period, per tenant, per attempt.
  metric('cost.provider.amount_micros', 'cost', 'None', ['provider', 'costType', 'tenantId', 'source'], 'Provider cost recorded, in micros of provider_cost_entry.currency (GATE-COST01: source labels estimated vs provider_api).'),

  // Publication — scheduled, published, failed by platform and error class.
  metric('publication.scheduled.count', 'publication', 'Count', ['tenantId', 'platform'], 'Publications scheduled (T17).'),
  metric('publication.published.count', 'publication', 'Count', ['tenantId', 'platform'], 'Publications completed (T19).'),
  metric('publication.failed.count', 'publication', 'Count', ['tenantId', 'platform', 'errorClass'], 'Publications terminally failed (T20).'),

  // Knowledge — ingestion throughput, failures by stage, embedding latency.
  metric('knowledge.ingestion.throughput.count', 'knowledge', 'Count', ['tenantId'], 'Knowledge sources ingested to ready.'),
  metric('knowledge.ingestion.failed.count', 'knowledge', 'Count', ['tenantId', 'stage'], 'Ingestion failures by pipeline stage.'),
  metric('knowledge.embedding.duration_ms', 'knowledge', 'Milliseconds', ['tenantId'], 'Embedding call latency.'),

  // Identity — active twins, revocations, propagation failures.
  metric('identity.twin.active.count', 'identity', 'Count', ['tenantId'], 'Digital Twins currently active.'),
  metric('identity.revocation.count', 'identity', 'Count', ['tenantId', 'subjectType'], 'Consent/twin/voice revocations recorded.'),
  metric('identity.propagation_failure.count', 'identity', 'Count', ['tenantId', 'provider'], 'Revocation propagation attempts that did not report succeeded.'),

  // Auth — login success/failure, lockouts, MFA challenges.
  metric('auth.login.count', 'auth', 'Count', ['outcome'], 'Login attempts by outcome (success/failure). Never dimensioned by email/identity.'),
  metric('auth.lockout.count', 'auth', 'Count', [], 'Accounts locked out after the configured threshold.'),
  metric('auth.mfa_challenge.count', 'auth', 'Count', ['outcome'], 'MFA challenges by outcome.'),

  // Deferred signal — model routing decisions (P10.03 AC-5). Dimensioned by
  // the configured policy id, never a raw model identifier (FF-09's spirit).
  metric('routing.decision.count', 'routing', 'Count', ['tenantId', 'modelPolicyId'], 'Model routing decisions made by the intelligence router.'),

  // Deferred signal — outbox relay lag (P7.02 AC-4).
  metric('outbox.relay_lag_ms', 'outbox', 'Milliseconds', [], 'Age of the oldest unpublished domain_event row at each relay pass.'),

  // Deferred signal — reconciliation loop lag + stuck-item counts (P7.07 AC-4).
  metric('reconciliation.loop_lag_ms', 'reconciliation', 'Milliseconds', ['loop'], 'Wall time a reconciliation pass took to complete.'),
  metric('reconciliation.stuck_items.count', 'reconciliation', 'Count', ['loop'], 'Items the pass found stuck beyond their reconciliation window.'),

  // observability.md §4's "Secret scan finding" alarm — published by the CI
  // security/static stage (FF-19), never by a running application process;
  // catalogued here so the alarm (P16.02) and this emitter share one name.
  metric('security.secret_scan_finding.count', 'security', 'Count', [], 'FF-19 findings from the CI security/static stage.'),
] as const;

const CATALOG_BY_NAME: ReadonlyMap<string, MetricDefinition> = new Map(
  METRIC_CATALOG.map((definition) => [definition.name, definition]),
);

export function metricNamesForDomain(domain: MetricDomain): readonly string[] {
  return METRIC_CATALOG.filter((m) => m.domain === domain).map((m) => m.name);
}

export type MetricDimensions = Record<string, string>;

export interface EmitMetricOptions {
  /** Defaults to `process.env.METRIC_NAMESPACE`-shaped config passed by the caller; never invented here. */
  namespace: string;
  /** Injected in tests. Defaults to stdout. */
  sink?: (line: string) => void;
  /** Injected in tests for deterministic timestamps. */
  clock?: () => number;
}

/**
 * Emit one data point for a declared metric, in CloudWatch EMF shape.
 *
 * Refuses an undeclared name (AC-5): a call site cannot invent a metric the
 * catalog does not know about, which is what keeps `P16.02`/`P16.08` unable
 * to drift from this file.
 */
export function emitMetric(
  name: string,
  value: number,
  dimensions: MetricDimensions = {},
  options: EmitMetricOptions,
): void {
  const definition = CATALOG_BY_NAME.get(name);
  if (!definition) {
    throw new Error(`emitMetric: "${name}" is not declared in METRIC_CATALOG (packages/observability/src/metrics.ts).`);
  }

  const sink = options.sink ?? ((line: string) => process.stdout.write(`${line}\n`));
  const clock = options.clock ?? (() => Date.now());
  const dimensionKeys = Object.keys(dimensions);

  const line = {
    _aws: {
      Timestamp: clock(),
      CloudWatchMetrics: [
        {
          Namespace: options.namespace,
          Dimensions: dimensionKeys.length > 0 ? [dimensionKeys] : [[]],
          Metrics: [{ Name: definition.name, Unit: definition.unit }],
        },
      ],
    },
    ...dimensions,
    [definition.name]: value,
  };
  sink(JSON.stringify(line));
}
