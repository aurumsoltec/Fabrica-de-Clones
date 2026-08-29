/**
 * P16.04 verification gate — "FF-31 green" / EX-P16-03.
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';
import { checkRetentionManifest, DATABASE_SCHEMA_RETENTION_DATASETS } from '../../scripts/fitness/lib/retention-manifest.mjs';

const temporary = [];
afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

function seedTree(manifest, { includeOperations = true, includeS3 = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff31-'));
  temporary.push(root);
  const retentionDir = join(root, 'packages', 'database', 'src', 'retention');
  mkdirSync(retentionDir, { recursive: true });
  writeFileSync(join(retentionDir, 'manifest.json'), JSON.stringify(manifest));
  if (includeOperations) {
    const exports = manifest
      .filter((e) => e.mechanism === 'scheduled-purge')
      .map((e) => `export async function ${e.implementedBy}() {}`)
      .join('\n');
    writeFileSync(join(retentionDir, 'operations.ts'), exports);
  }
  if (includeS3) {
    mkdirSync(join(root, 'infra', 'modules', 's3'), { recursive: true });
    writeFileSync(join(root, 'infra', 'modules', 's3', 'main.tf'), 'resource "aws_s3_bucket_lifecycle_configuration" "media" {}');
  }
  return root;
}

const FULL_MANIFEST = [
  ...DATABASE_SCHEMA_RETENTION_DATASETS.filter((d) => d !== 'media assets').map((dataset) => ({
    dataset,
    mechanism: 'scheduled-purge',
    implementedBy: `purge_${dataset.replace(/[^a-zA-Z]/g, '_')}`,
  })),
  { dataset: 'idempotency_key', mechanism: 'scheduled-purge', implementedBy: 'purgeIdempotency' },
  { dataset: 'media assets', mechanism: 's3-lifecycle', implementedBy: 'infra/modules/s3' },
];

describe('FF-31 — every database-schema.md §5 dataset resolves to a mechanism', () => {
  it('a complete manifest with real exports and the S3 lifecycle rule is green', () => {
    const root = seedTree(FULL_MANIFEST);
    const { ok, violations } = checkRetentionManifest(root);
    expect(ok, JSON.stringify(violations)).toBe(true);
  });

  it('EX — a dataset missing from the manifest fails', () => {
    const incomplete = FULL_MANIFEST.filter((e) => e.dataset !== 'audit_record');
    const root = seedTree(incomplete);
    const { ok, violations } = checkRetentionManifest(root);
    expect(ok).toBe(false);
    expect(violations.some((v) => v.includes('audit_record'))).toBe(true);
  });

  it('EX — a manifest entry naming a function that is not exported fails', () => {
    const root = seedTree(FULL_MANIFEST, { includeOperations: false });
    const { ok, violations } = checkRetentionManifest(root);
    expect(ok).toBe(false);
    expect(violations.length).toBeGreaterThan(0);
  });

  it('EX — an S3-lifecycle dataset with no lifecycle resource fails', () => {
    const root = seedTree(FULL_MANIFEST, { includeS3: false });
    const { ok, violations } = checkRetentionManifest(root);
    expect(ok).toBe(false);
    expect(violations.some((v) => v.includes('media assets'))).toBe(true);
  });

  it('the real repository is green', () => {
    const { ok, violations } = checkRetentionManifest(join(process.cwd()));
    expect(ok, JSON.stringify(violations)).toBe(true);
  });
});
