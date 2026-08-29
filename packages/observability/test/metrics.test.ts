import { describe, expect, it } from 'vitest';
import { METRIC_CATALOG, METRIC_DOMAINS, emitMetric, metricNamesForDomain, type MetricDomain } from '../src/metrics';

/**
 * P16.01 — "Integration coverage asserting each domain in `observability.md`
 * §3 produces at least one metric under exercise, and that the four deferred
 * signals are among them."
 *
 * This is the emitter-level half: every declared domain has at least one
 * metric, every metric round-trips through `emitMetric` in valid EMF shape,
 * and the catalog is the only way a name becomes emittable (AC-5). Call-site
 * exercise (an HTTP request actually producing `api.request.count`, a T11
 * commit actually producing `usage.commit.count`, etc.) lives in each
 * domain's own integration suite, alongside the business logic it observes.
 */

const OBSERVABILITY_MD_DOMAINS: MetricDomain[] = [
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
];

describe('P16.01 AC-1 — every observability.md §3 domain has declared metrics', () => {
  it.each(OBSERVABILITY_MD_DOMAINS)('%s has at least one metric', (domain) => {
    expect(metricNamesForDomain(domain).length).toBeGreaterThan(0);
  });
});

describe('P16.01 AC-2 — the four deferred signals are named', () => {
  it('model routing decisions (P10.03)', () => {
    expect(METRIC_CATALOG.some((m) => m.name === 'routing.decision.count')).toBe(true);
  });

  it('outbox relay lag (P7.02)', () => {
    expect(METRIC_CATALOG.some((m) => m.name === 'outbox.relay_lag_ms')).toBe(true);
  });

  it('reconciliation loop lag and stuck-item counts (P7.07)', () => {
    expect(METRIC_CATALOG.some((m) => m.name === 'reconciliation.loop_lag_ms')).toBe(true);
    expect(METRIC_CATALOG.some((m) => m.name === 'reconciliation.stuck_items.count')).toBe(true);
  });

  it('queue oldest-message age (P7.03)', () => {
    expect(METRIC_CATALOG.some((m) => m.name === 'queue.oldest_message_age_seconds')).toBe(true);
  });
});

describe('P16.01 AC-3 — committed-without-asset count (RISK-19)', () => {
  it('is declared under the ingestion domain', () => {
    const def = METRIC_CATALOG.find((m) => m.name === 'ingestion.committed_without_asset.count');
    expect(def?.domain).toBe('ingestion');
  });
});

describe('P16.01 AC-4 — tenantId dimensions are always the opaque UUID, never PII', () => {
  it('no dimension name looks like a personal attribute', () => {
    const forbidden = /email|name|phone|address|ssn|cpf/i;
    for (const definition of METRIC_CATALOG) {
      for (const dimension of definition.dimensions) {
        expect(dimension, `${definition.name} dimension "${dimension}"`).not.toMatch(forbidden);
      }
    }
  });
});

describe('P16.01 AC-5 — a metric name is defined once, emitMetric is the only emission path', () => {
  it('every catalog name is unique', () => {
    const names = METRIC_CATALOG.map((m) => m.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('emitMetric refuses an undeclared name', () => {
    expect(() => emitMetric('not.a.real.metric', 1, {}, { namespace: 'Vyra/Test' })).toThrow(/not declared/);
  });

  it('emits a valid CloudWatch EMF line for a declared metric with dimensions', () => {
    const lines: string[] = [];
    emitMetric(
      'api.request.count',
      1,
      { tenantId: '3fa85f64-5717-4562-b3fc-2c963f66afa6', routeClass: 'read' },
      { namespace: 'Vyra/Test', sink: (line) => lines.push(line), clock: () => 1_700_000_000_000 },
    );

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]!);
    expect(parsed._aws.Timestamp).toBe(1_700_000_000_000);
    expect(parsed._aws.CloudWatchMetrics[0].Namespace).toBe('Vyra/Test');
    expect(parsed._aws.CloudWatchMetrics[0].Dimensions).toEqual([['tenantId', 'routeClass']]);
    expect(parsed._aws.CloudWatchMetrics[0].Metrics).toEqual([{ Name: 'api.request.count', Unit: 'Count' }]);
    expect(parsed.tenantId).toBe('3fa85f64-5717-4562-b3fc-2c963f66afa6');
    expect(parsed.routeClass).toBe('read');
    expect(parsed['api.request.count']).toBe(1);
  });

  it('emits with no dimensions when none are given', () => {
    const lines: string[] = [];
    emitMetric('auth.lockout.count', 1, {}, { namespace: 'Vyra/Test', sink: (line) => lines.push(line) });
    const parsed = JSON.parse(lines[0]!);
    expect(parsed._aws.CloudWatchMetrics[0].Dimensions).toEqual([[]]);
  });
});

describe('every metric domain constant is exercised by the catalog', () => {
  it.each(METRIC_DOMAINS)('%s has at least one catalog entry', (domain) => {
    expect(METRIC_CATALOG.some((m) => m.domain === domain)).toBe(true);
  });
});
