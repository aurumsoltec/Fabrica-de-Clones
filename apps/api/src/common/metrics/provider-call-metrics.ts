import { emitMetric } from '@vyra/observability';
import { isProviderError } from '@vyra/providers';

/**
 * P16.01 AC-1 — the `providers` metric domain's call rate/latency/error-class
 * signals (`observability.md` §3), emitted at every real provider call site.
 *
 * `packages/providers` cannot depend on `@vyra/observability` itself
 * (`architecture.md` §2.2's fixed dependency set), so emission happens here,
 * at the one application-layer boundary every provider call already crosses
 * — the same reasoning `ApiMetricsMiddleware` applies to the `api` domain.
 *
 * `provider.retry.count`/`provider.breaker.state`/`provider.rate_limit_hit.count`
 * are catalogued but not emitted from this helper: they require
 * `executeWithResilience`/`CircuitBreaker` (`packages/providers/src/resilience.ts`),
 * which no application call site invokes yet — every provider adapter today
 * is the mock GATE-HG01/GATE-HG02/GATE-EL01 leave in place. Wiring those three
 * signals is real work for whichever story first calls `executeWithResilience`,
 * not a call site to invent here.
 */
export async function withProviderCallMetrics<T>(
  vendor: string,
  namespace: string,
  operation: () => Promise<T>,
): Promise<T> {
  const startedAt = Date.now();
  try {
    const result = await operation();
    emitMetric('provider.call.count', 1, { vendor }, { namespace });
    emitMetric('provider.call.duration_ms', Date.now() - startedAt, { vendor }, { namespace });
    return result;
  } catch (error) {
    emitMetric('provider.call.count', 1, { vendor }, { namespace });
    emitMetric('provider.call.duration_ms', Date.now() - startedAt, { vendor }, { namespace });
    emitMetric(
      'provider.call.error.count',
      1,
      { vendor, errorClass: isProviderError(error) ? error.errorClass : 'unknown' },
      { namespace },
    );
    throw error;
  }
}
