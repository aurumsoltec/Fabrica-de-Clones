/**
 * @vyra/observability — structured logger, correlation context, metric emitters
 * (architecture.md §2.2). Cross-cutting infrastructure, not a domain module.
 *
 * Wave 1 shipped the logger and the correlation context, which are what the
 * five §2.1 processes need in order to boot and be traceable (cicd.md §3).
 * `P16.01`/`P16.07` complete the package: the redaction layer FF-20 proves,
 * and the metric emitters/catalog every domain in `observability.md` §3
 * shares with `P16.02`'s alarms and `P16.08`'s dashboards.
 */

export {
  LOG_LEVELS,
  REDACTED,
  createLogger,
  type LogFields,
  type LogLevel,
  type Logger,
  type LoggerOptions,
} from './logger';

export {
  currentCorrelation,
  currentCorrelationId,
  newCorrelationId,
  withCorrelation,
  type CorrelationContext,
} from './correlation';

export { redact, type RedactableFields } from './redaction';

export {
  METRIC_CATALOG,
  emitMetric,
  metricNamesForDomain,
  type MetricDefinition,
  type MetricDomain,
  type MetricDimensions,
  type MetricUnit,
} from './metrics';
