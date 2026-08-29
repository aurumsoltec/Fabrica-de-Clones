#!/usr/bin/env node
/**
 * P17.01 AC-3 / cicd.md §6 — no long-lived AWS access key anywhere in
 * `infra/` or `.github/workflows/`. CI authenticates via OIDC federation to
 * a role, never a static key.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const FORBIDDEN_PATTERNS = [
  { pattern: /AWS_SECRET_ACCESS_KEY/, reason: 'static AWS secret access key' },
  { pattern: /AWS_ACCESS_KEY_ID/, reason: 'static AWS access key id' },
  { pattern: /\baws_access_key\s*=/, reason: 'Terraform provider static access_key argument' },
  { pattern: /\baws_secret_key\s*=/, reason: 'Terraform provider static secret_key argument' },
];

/** Access-key style credentials, e.g. AKIA-prefixed, never belong in source. */
const AKIA_PATTERN = /\bAKIA[0-9A-Z]{16}\b/;

function listFiles(dir, exts) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (entry === '.terraform' || entry === 'node_modules') continue;
      out.push(...listFiles(full, exts));
    } else if (exts.includes(extname(entry))) {
      out.push(full);
    }
  }
  return out;
}

export function checkNoLongLivedCredentials(dirs) {
  const violations = [];

  for (const dir of dirs) {
    let files;
    try {
      files = listFiles(dir, ['.tf', '.tfvars', '.yml', '.yaml']);
    } catch {
      continue; // Directory does not exist in this checkout — nothing to scan.
    }

    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      for (const { pattern, reason } of FORBIDDEN_PATTERNS) {
        if (pattern.test(source)) violations.push({ file, reason });
      }
      if (AKIA_PATTERN.test(source)) {
        violations.push({ file, reason: 'a literal AWS access key id (AKIA...)' });
      }
    }
  }

  return { ok: violations.length === 0, violations };
}

function main() {
  const dirs = process.argv.slice(2);
  const target = dirs.length > 0 ? dirs : ['infra', '.github/workflows'];
  const { ok, violations } = checkNoLongLivedCredentials(target);

  if (ok) {
    console.log(`PASS  no-long-lived-credentials — ${target.join(', ')}`);
    process.exit(0);
  }

  console.error('FAIL  no-long-lived-credentials:');
  for (const v of violations) {
    console.error(`  ${v.file}: ${v.reason}`);
  }
  process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
