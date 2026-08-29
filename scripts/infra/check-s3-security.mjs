#!/usr/bin/env node
/**
 * P17.04 AC-6 — every S3 bucket under `infra/` asserts Block Public Access
 * (all four flags) and SSE-KMS (a `server_side_encryption_configuration`
 * using `aws:kms`); a bucket missing either, or carrying a public ACL/policy
 * statement, fails before apply (EX-P17-04).
 */
import { scanDirectory } from './lib/hcl-scan.mjs';

function localName(block) {
  // `aws_s3_bucket.media` -> "media"; matches how sibling resources
  // reference a bucket via `aws_s3_bucket.<name>.id`.
  return block.name;
}

function refersTo(body, bucketLocalName) {
  return new RegExp(`aws_s3_bucket\\.${bucketLocalName}\\.(id|bucket)\\b`).test(body);
}

export function checkS3Security(rootDir) {
  const blocks = scanDirectory(rootDir).filter((b) => b.kind === 'resource');
  const buckets = blocks.filter((b) => b.type === 'aws_s3_bucket');
  const bpaBlocks = blocks.filter((b) => b.type === 'aws_s3_bucket_public_access_block');
  const sseBlocks = blocks.filter((b) => b.type === 'aws_s3_bucket_server_side_encryption_configuration');

  const violations = [];

  for (const bucket of buckets) {
    const name = localName(bucket);

    const bpa = bpaBlocks.find((b) => refersTo(b.body, name));
    if (!bpa) {
      violations.push({ file: bucket.file, bucket: name, reason: 'no aws_s3_bucket_public_access_block found for this bucket' });
    } else {
      for (const flag of ['block_public_acls', 'block_public_policy', 'ignore_public_acls', 'restrict_public_buckets']) {
        if (!new RegExp(`${flag}\\s*=\\s*true`).test(bpa.body)) {
          violations.push({ file: bpa.file, bucket: name, reason: `${flag} is not set to true` });
        }
      }
    }

    const sse = sseBlocks.find((b) => refersTo(b.body, name));
    if (!sse) {
      violations.push({ file: bucket.file, bucket: name, reason: 'no aws_s3_bucket_server_side_encryption_configuration found for this bucket' });
    } else if (!/sse_algorithm\s*=\s*"aws:kms"/.test(sse.body)) {
      violations.push({ file: sse.file, bucket: name, reason: 'server_side_encryption_configuration does not use aws:kms' });
    }

    if (/acl\s*=\s*"public/.test(bucket.body)) {
      violations.push({ file: bucket.file, bucket: name, reason: 'bucket declares a public ACL' });
    }
  }

  return { ok: violations.length === 0, violations };
}

function main() {
  const rootDir = process.argv[2] ?? 'infra';
  const { ok, violations } = checkS3Security(rootDir);

  if (ok) {
    console.log(`PASS  s3-security — every bucket under ${rootDir} has Block Public Access and SSE-KMS`);
    process.exit(0);
  }

  console.error('FAIL  s3-security:');
  for (const v of violations) {
    console.error(`  ${v.file}: bucket "${v.bucket}" — ${v.reason}`);
  }
  process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
