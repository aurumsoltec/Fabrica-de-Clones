/**
 * apps/worker-ai — architecture.md §2.1.
 *
 * Process shell (P1.09) plus the `knowledge-ingest` consume loop (P9.01 AC-4,
 * P9.02 AC-4) — the first worker wired to `P7.04`'s `consumeOnce` with a real
 * handler. `content-generate` is not consumed here: no handler exists for it
 * yet (P10, out of scope for this epic).
 */
import { createDatabase, queue } from '@vyra/database';
import { createLogger } from '@vyra/observability';
import { MockIntelligenceProvider, MockStorageProvider } from '@vyra/providers';
import { manifest } from './manifest';
import { startWorker } from './runtime';
import { buildKnowledgeConfig } from './knowledge/config';
import { startConsumeLoop } from './knowledge/consume-loop';
import { createKnowledgeIngestHandler } from './knowledge/handler';
import { createObjectReader } from './knowledge/object-reader';

const worker = startWorker({ manifest });
const logger = createLogger({
  service: manifest.process,
  level: worker.config.LOG_LEVEL,
  commitSha: worker.config.COMMIT_SHA,
});

if (!worker.config.DATABASE_URL) {
  logger.warn(
    'DATABASE_URL is not set — the knowledge-ingest consume loop is not started; the process ' +
      'still boots, reports liveness and drains cleanly on SIGTERM (P1.09), it simply consumes nothing',
  );
} else if (worker.config.PROVIDER_MODE === 'live') {
  // No live IntelligenceProvider or StorageProvider adapter exists in this
  // codebase yet (P10, P17) — refusing to boot into live mode here is the
  // same discipline `resolveProviderModes` applies: never silently fall back
  // to a mock that produces fabricated output (packages/providers/src/mode.ts).
  logger.error(
    'PROVIDER_MODE=live has no knowledge-engine adapter yet (LLM embeddings: P10; S3: P17) — refusing to start the consume loop',
  );
} else {
  const db = createDatabase({ url: worker.config.DATABASE_URL, role: 'vyra_app' });
  const sqsClient = queue.createSqsClient();

  const knowledgeConfig = buildKnowledgeConfig(worker.config);
  const intelligenceProvider = new MockIntelligenceProvider();
  const storageProvider = new MockStorageProvider();
  const objectReader = createObjectReader({
    storage: storageProvider,
    signedReadTtlSeconds: 300,
    maxBytes: knowledgeConfig.maxUploadBytes,
  });

  const queueUrl = process.env.VYRA_KNOWLEDGE_INGEST_QUEUE_URL;
  const dlqUrl = process.env.VYRA_KNOWLEDGE_INGEST_DLQ_URL;
  if (!queueUrl || !dlqUrl) {
    logger.warn(
      'VYRA_KNOWLEDGE_INGEST_QUEUE_URL / VYRA_KNOWLEDGE_INGEST_DLQ_URL are not set — the consume loop is not started',
    );
  } else {
    startConsumeLoop({
      worker,
      db,
      sqsClient,
      queueUrl,
      dlqUrl,
      handler: createKnowledgeIngestHandler({
        config: knowledgeConfig,
        intelligenceProvider,
        objectReader,
        metricNamespace: worker.config.METRIC_NAMESPACE,
      }),
      logger,
    });
  }
}
