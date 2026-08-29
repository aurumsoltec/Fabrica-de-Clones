import type { JobHandler, PublishableDomainEvent } from '@vyra/database';
import type { IntelligenceProvider } from '@vyra/providers';
import type { KnowledgeConfig } from './config';
import type { ObjectReader } from './object-reader';
import { runIngestionPipeline } from './pipeline';

/**
 * The `knowledge-ingest` queue's job handler (P9.01 AC-4, P9.02 AC-4).
 *
 * Wired into `consumeOnce` (P7.04): always invoked inside the
 * `TenantContext` transaction the worker harness opened for this message, so
 * the pipeline's tenant-scoped repository calls need nothing beyond the `tx`
 * they are handed. `KnowledgeSourceReceived`'s payload names only the
 * `sourceId` — the row itself, not the event, is the source of truth for
 * everything the pipeline needs to know about the source.
 */

export interface CreateKnowledgeIngestHandlerOptions {
  config: KnowledgeConfig;
  intelligenceProvider: IntelligenceProvider;
  objectReader: ObjectReader;
  metricNamespace: string;
}

function sourceIdFrom(event: PublishableDomainEvent): string {
  const payload = event.payload as { sourceId?: unknown };
  if (typeof payload?.sourceId !== 'string' || payload.sourceId.length === 0) {
    throw new Error(`KnowledgeSourceReceived event ${event.id} carries no sourceId`);
  }
  return payload.sourceId;
}

export function createKnowledgeIngestHandler(options: CreateKnowledgeIngestHandlerOptions): JobHandler {
  return async (event, tx) => {
    if (event.type !== 'KnowledgeSourceReceived') {
      // The queue may one day carry other event types; this handler only
      // knows how to ingest. Anything else is a wiring bug, not a retryable
      // transient failure, so it is thrown rather than silently ignored.
      throw new Error(`knowledge-ingest handler received unexpected event type "${event.type}"`);
    }

    await runIngestionPipeline(tx, sourceIdFrom(event), {
      config: options.config,
      intelligenceProvider: options.intelligenceProvider,
      objectReader: options.objectReader,
      correlationId: event.correlationId,
      causationId: event.causationId,
      metricNamespace: options.metricNamespace,
    });
  };
}
