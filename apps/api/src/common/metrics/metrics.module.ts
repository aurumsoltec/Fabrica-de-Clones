import { Global, Module } from '@nestjs/common';
import { METRIC_NAMESPACE } from './metrics.tokens';

/**
 * `@Global()` so every domain module can inject `METRIC_NAMESPACE` (P16.01)
 * without each one re-declaring the provider or importing this module
 * explicitly — the same reasoning `COMMIT_SHA` would use if more than the
 * health route needed it.
 */
@Global()
@Module({})
export class MetricsModule {
  static register(metricNamespace: string) {
    return {
      module: MetricsModule,
      providers: [{ provide: METRIC_NAMESPACE, useValue: metricNamespace }],
      exports: [METRIC_NAMESPACE],
    };
  }
}
