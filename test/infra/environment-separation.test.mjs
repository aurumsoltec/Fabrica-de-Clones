/**
 * P16.10 AC-1 — "A verification asserts that development, staging and
 * production share no database, bucket, queue, secret, credential, token or
 * provider key."
 *
 * `scripts/infra/check-separation.mjs` (P17.02) already catches a shared
 * module leaking one environment's *literal* name into another. This test
 * closes the complementary half: every environment-identifying resource
 * NFR-12 names — RDS instance, S3 buckets, SQS queues, Secrets Manager
 * paths, the KMS alias, and the Terraform state backend itself — must
 * actually interpolate `var.environment` (or `local.prefix`, which is built
 * from it), never a bare literal with no environment reference at all. That
 * class of mistake produces one shared resource across every environment
 * and would not trip `check-separation.mjs`'s "hardcoded other-environment
 * name" regex, because it names no environment at all.
 *
 * Static only (no AWS credentials in this environment — recorded honestly
 * in the P16 session audit rather than fabricating a live check).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

const ROOT = process.cwd();
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

const ENV_REF = /var\.environment|local\.prefix/;

describe('P16.10 AC-1 — environment-identifying resources interpolate var.environment', () => {
  it('S3 bucket names (media, knowledge) reference the per-environment prefix', () => {
    const source = read('infra/modules/s3/main.tf');
    for (const m of source.matchAll(/^\s*bucket\s*=\s*"([^"]*)"/gm)) {
      expect(m[1], `s3 bucket literal "${m[1]}" does not reference var.environment/local.prefix`).toMatch(ENV_REF);
    }
  });

  it('SQS queue and DLQ names reference the per-environment prefix', () => {
    const source = read('infra/modules/sqs/main.tf');
    const nameLines = [...source.matchAll(/^\s*name\s*=\s*"([^"]*)"/gm)];
    expect(nameLines.length).toBeGreaterThan(0);
    for (const m of nameLines) {
      expect(m[1], `sqs name literal "${m[1]}" does not reference var.environment/local.prefix`).toMatch(ENV_REF);
    }
  });

  it('Secrets Manager paths are namespaced under /vyra/<environment>/', () => {
    const source = read('infra/modules/secrets/main.tf');
    const nameLines = [...source.matchAll(/^\s*name\s*=\s*"([^"]*)"/gm)];
    expect(nameLines.length).toBeGreaterThan(0);
    for (const m of nameLines) {
      expect(m[1], `secret path literal "${m[1]}" does not reference var.environment`).toMatch(/var\.environment/);
    }
  });

  it('the RDS instance identifier references the per-environment prefix', () => {
    const source = read('infra/modules/rds/main.tf');
    const m = /^\s*identifier\s*=\s*"([^"]*)"/m.exec(source);
    expect(m, 'infra/modules/rds/main.tf has no "identifier = " line').not.toBeNull();
    expect(m[1]).toMatch(ENV_REF);
  });

  it('the KMS workload key alias references the per-environment prefix', () => {
    const source = read('infra/modules/kms/main.tf');
    const m = /^\s*name\s*=\s*"alias\/([^"]*)"/m.exec(source);
    expect(m, 'infra/modules/kms/main.tf has no "alias/" name line').not.toBeNull();
    expect(m[1]).toMatch(ENV_REF);
  });

  it('each environment root declares a distinct environment literal', () => {
    const envs = ['development', 'staging', 'production'];
    const declared = envs.map((env) => {
      const source = read(`infra/environments/${env}/main.tf`);
      const m = /environment\s*=\s*"([^"]*)"/.exec(source);
      expect(m, `infra/environments/${env}/main.tf declares no environment = "..."`).not.toBeNull();
      return m[1];
    });
    expect(new Set(declared).size).toBe(envs.length);
    expect(declared).toEqual(envs);
  });

  it('each environment has a distinct Terraform state backend (bucket and KMS key)', () => {
    const envs = ['development', 'staging', 'production'];
    const backends = envs.map((env) => {
      const source = read(`infra/environments/${env}/backend.tf`);
      const bucket = /bucket\s*=\s*"([^"]*)"/.exec(source)?.[1];
      const kmsKeyId = /kms_key_id\s*=\s*"([^"]*)"/.exec(source)?.[1];
      expect(bucket, `infra/environments/${env}/backend.tf has no backend bucket`).toBeDefined();
      expect(kmsKeyId, `infra/environments/${env}/backend.tf has no backend kms_key_id`).toBeDefined();
      return { env, bucket, kmsKeyId };
    });
    expect(new Set(backends.map((b) => b.bucket)).size).toBe(envs.length);
    expect(new Set(backends.map((b) => b.kmsKeyId)).size).toBe(envs.length);
  });
});
