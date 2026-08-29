export {
  purgeExpiredAuditRecords,
  purgeExpiredIdempotencyKeys,
  purgeKnowledgeForClosedTenants,
  purgePublishedDomainEvents,
  purgeStalePerformanceRawPayloads,
  purgeStaleWebhookPayloads,
  runAllRetentionJobs,
  type RetentionResult,
} from './operations';

import manifestJson from './manifest.json';

/** P16.04 AC-4, FF-31 — the single source of truth cross-checked against `database-schema.md` §5. */
export interface RetentionManifestEntry {
  dataset: string;
  retention: string;
  basis: string;
  mechanism: 'scheduled-purge' | 's3-lifecycle';
  executorRole: 'vyra_app' | 'vyra_migrator' | 'terraform';
  implementedBy: string;
}

export const RETENTION_MANIFEST: readonly RetentionManifestEntry[] = manifestJson as RetentionManifestEntry[];
