export {
  DEFAULT_QUEUE_SETTINGS,
  DEFAULT_RETRY_POLICY_BY_ERROR_CLASS,
  QUEUE_NAMES,
  backoffDelayMs,
  dlqNameFor,
  errorClassSchema,
  queueSettingsSchema,
  retryClassPolicySchema,
  type ErrorClass,
  type QueueName,
  type QueueSettings,
  type RetryClassPolicy,
} from './config';

export { createSqsClient, type CreateSqsClientOptions } from './sqs-client';

export { ensureAllQueues, ensureQueueTopology, type QueueUrls } from './topology';

export {
  deleteMessage,
  delayRedelivery,
  getQueueAttributes,
  moveToDlq,
  queueAgeMs,
  receiveMessages,
  sendMessage,
  type ReceivedMessage,
} from './messages';

export { SqsOutboxPublisher } from './sqs-publisher';

export {
  getAllQueueDepthMetrics,
  getQueueDepthMetrics,
  peekDlqMessages,
  type QueueDepthMetrics,
  type QueueDepthResult,
  type QueueDepthUnavailable,
  type DlqMessageSummary,
  type DlqPeekResult,
} from './observability';
