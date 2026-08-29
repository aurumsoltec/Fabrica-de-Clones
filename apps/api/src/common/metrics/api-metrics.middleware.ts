import { Inject, Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { emitMetric } from '@vyra/observability';
import { METRIC_NAMESPACE } from './metrics.tokens';

/**
 * The `api` metric domain (P16.01, `observability.md` §3: "request rate,
 * error rate by code, P50/P95/P99 latency by route class").
 *
 * `routeClass` is `read`/`write` from the HTTP method — the same distinction
 * `NFR-01`/`NFR-02` and `scalability-gates.md` §1 draw between read and write
 * latency, so the dashboard/alarm dimension matches the NFR it is measured
 * against rather than a route-by-route cardinality explosion.
 */
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function routeClassFor(method: string): 'read' | 'write' {
  return READ_METHODS.has(method.toUpperCase()) ? 'read' : 'write';
}

@Injectable()
export class ApiMetricsMiddleware implements NestMiddleware {
  constructor(@Inject(METRIC_NAMESPACE) private readonly namespace: string) {}

  use(request: Request, response: Response, next: NextFunction): void {
    const startedAt = Date.now();
    const routeClass = routeClassFor(request.method);

    response.on('finish', () => {
      const durationMs = Date.now() - startedAt;
      emitMetric('api.request.count', 1, { routeClass }, { namespace: this.namespace });
      emitMetric('api.request.duration_ms', durationMs, { routeClass }, { namespace: this.namespace });
      if (response.statusCode >= 400) {
        emitMetric(
          'api.request.error.count',
          1,
          { routeClass, statusCode: String(response.statusCode) },
          { namespace: this.namespace },
        );
      }
    });

    next();
  }
}
