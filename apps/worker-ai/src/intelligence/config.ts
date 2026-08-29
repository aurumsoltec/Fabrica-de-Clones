import type { WorkerConfig } from '@vyra/config';
import type { AppEnvironment } from '@vyra/config';
import { DEFAULT_INJECTION_MARKERS } from './output-validator';

/**
 * Typed intelligence-engine configuration, derived once from `WorkerConfig`
 * (FF-13 — every limit and marker list the engine uses comes from
 * configuration, mirroring `../knowledge/config.ts`'s own convention).
 */
export interface IntelligenceConfig {
  defaultQualityProfile: string;
  maxDataRegionChars: number;
  environment: AppEnvironment;
  currency: string;
  injectionMarkers: readonly string[];
  retrievalLimit: number;
  embeddingModel: string;
  scriptWordsPerMinute: number;
  /** P16.01 AC-2 — the deferred `routing.decision.count` signal (P10.03 AC-5). */
  metricNamespace: string;
}

export function buildIntelligenceConfig(config: WorkerConfig): IntelligenceConfig {
  return {
    defaultQualityProfile: config.INTELLIGENCE_DEFAULT_QUALITY_PROFILE,
    maxDataRegionChars: config.INTELLIGENCE_CONTEXT_MAX_CHARS,
    environment: config.APP_ENV,
    currency: config.INTELLIGENCE_COST_CURRENCY,
    injectionMarkers: DEFAULT_INJECTION_MARKERS,
    retrievalLimit: config.KNOWLEDGE_RETRIEVAL_DEFAULT_LIMIT,
    embeddingModel: config.KNOWLEDGE_EMBEDDING_MODEL,
    scriptWordsPerMinute: config.SCRIPT_WORDS_PER_MINUTE,
    metricNamespace: config.METRIC_NAMESPACE,
  };
}
