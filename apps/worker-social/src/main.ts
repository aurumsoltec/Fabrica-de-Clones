/**
 * apps/worker-social — architecture.md §2.1.
 *
 * Process shell (P1.09) plus the `notification-send` consume loop (P16.06
 * AC-3) — the first real handler this worker wires to `P7.04`'s
 * `consumeOnce`. `publish`, `metrics-collect` and `webhook-process` are not
 * consumed here: their reconciler passes (`dispatcher.ts`,
 * `metrics-collector.ts`, token refresh) exist and are integration-tested,
 * but wiring them into a running loop is a separate, pre-existing gap this
 * story does not close (out of scope for P16.06).
 */
import { createDatabase, queue } from '@vyra/database';
import { createLogger } from '@vyra/observability';
import { MOCK_PORTS } from '@vyra/providers';
import { manifest } from './manifest';
import { startWorker } from './runtime';
import { createNotificationDispatchHandler } from './social/notification-dispatch';
import { startNotificationConsumeLoop } from './social/notification-consume-loop';

const worker = startWorker({ manifest });
const logger = createLogger({
  service: manifest.process,
  level: worker.config.LOG_LEVEL,
  commitSha: worker.config.COMMIT_SHA,
});

if (!worker.config.DATABASE_URL) {
  logger.warn(
    'DATABASE_URL is not set — the notification-send consume loop is not started; the process ' +
      'still boots, reports liveness and drains cleanly on SIGTERM (P1.09), it simply consumes nothing',
  );
} else if (worker.config.PROVIDER_MODE === 'live') {
  // ADR-0027 / GATE-NOTIF01 — no live channel adapter exists for any
  // notification kind yet, in-app included; refusing live mode here is the
  // same discipline every other not-yet-implemented adapter in this
  // codebase applies (packages/providers/src/mode.ts).
  logger.error('PROVIDER_MODE=live has no notification channel adapter yet (GATE-NOTIF01) — refusing to start the consume loop');
} else {
  const db = createDatabase({ url: worker.config.DATABASE_URL, role: 'vyra_app' });
  const sqsClient = queue.createSqsClient();

  const queueUrl = process.env.VYRA_NOTIFICATION_SEND_QUEUE_URL;
  const dlqUrl = process.env.VYRA_NOTIFICATION_SEND_DLQ_URL;
  if (!queueUrl || !dlqUrl) {
    logger.warn(
      'VYRA_NOTIFICATION_SEND_QUEUE_URL / VYRA_NOTIFICATION_SEND_DLQ_URL are not set — the consume loop is not started',
    );
  } else {
    startNotificationConsumeLoop({
      worker,
      db,
      sqsClient,
      queueUrl,
      dlqUrl,
      handler: createNotificationDispatchHandler(MOCK_PORTS.notification()),
      logger,
    });
  }
}
