/**
 * FF-31 — "Retention policies exist for every retained dataset."
 * fitness-functions.md FF-31 · database-schema.md §5 · P16.04
 *
 * `database-schema.md` §5 is the authoritative table; this compares it
 * against `packages/database/src/retention/manifest.json` (the same JSON
 * `RETENTION_MANIFEST` in application code reads) and, for a
 * `scheduled-purge` entry, that the named function is actually exported
 * from `packages/database/src/retention/operations.ts` — a manifest claim
 * with no matching export is exactly the gap this check exists to catch.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

/** database-schema.md §5, verbatim dataset column. */
export const DATABASE_SCHEMA_RETENTION_DATASETS = [
  'audit_record',
  'performance_snapshot.raw_payload',
  'webhook_event.payload',
  'domain_event published rows',
  'knowledge_chunk of revoked tenant',
  'media assets',
];

/**
 * @param {string} rootDir
 * @returns {{ ok: boolean, violations: string[] }}
 */
export function checkRetentionManifest(rootDir) {
  const violations = [];
  const manifestPath = join(rootDir, 'packages', 'database', 'src', 'retention', 'manifest.json');
  const operationsPath = join(rootDir, 'packages', 'database', 'src', 'retention', 'operations.ts');
  const s3ModulePath = join(rootDir, 'infra', 'modules', 's3', 'main.tf');

  if (!existsSync(manifestPath)) {
    return { ok: false, violations: [`retention manifest not found at ${manifestPath}`] };
  }

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const operationsSource = existsSync(operationsPath) ? readFileSync(operationsPath, 'utf8') : '';
  const s3Source = existsSync(s3ModulePath) ? readFileSync(s3ModulePath, 'utf8') : '';

  // `database-schema.md` §5's dataset list also includes `idempotency_key`
  // via §3.7's own text ("expires_at"), which §5's table itself does not
  // list as a distinct row — `idempotency_key` is nonetheless a retained
  // dataset (P7.05 AC-4) and is required here too.
  const requiredDatasets = [...DATABASE_SCHEMA_RETENTION_DATASETS, 'idempotency_key'];

  const byDataset = new Map(manifest.map((entry) => [entry.dataset, entry]));

  for (const dataset of requiredDatasets) {
    const entry = byDataset.get(dataset);
    if (!entry) {
      violations.push(`"${dataset}" has no retention manifest entry`);
      continue;
    }
    if (entry.mechanism === 'scheduled-purge') {
      const exportPattern = new RegExp(`export\\s+async\\s+function\\s+${entry.implementedBy}\\b`);
      if (!exportPattern.test(operationsSource)) {
        violations.push(`"${dataset}" names implementedBy "${entry.implementedBy}", which is not exported from retention/operations.ts`);
      }
    } else if (entry.mechanism === 's3-lifecycle') {
      if (!/aws_s3_bucket_lifecycle_configuration/.test(s3Source)) {
        violations.push(`"${dataset}" claims an S3 lifecycle mechanism, but no aws_s3_bucket_lifecycle_configuration resource was found`);
      }
    } else {
      violations.push(`"${dataset}" has an unrecognised mechanism "${entry.mechanism}"`);
    }
  }

  return { ok: violations.length === 0, violations };
}
