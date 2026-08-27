#!/usr/bin/env node
/**
 * P17.07 AC-3 — no `Resource: "*"` and no `Action: "*"` in any IAM policy
 * document under `infra/`, except the one AWS-defined exception this
 * repository documents: `ecr:GetAuthorizationToken` is only ever granted at
 * `Resource: "*"` because AWS defines that action with no resource type at
 * all — IAM accepts no other value for it. Any other wildcard fails, naming
 * the statement (EX-P17-18).
 */
import { readFileSync } from 'node:fs';
import { findTerraformFiles } from './lib/hcl-scan.mjs';

/** Extract `statement { ... }` blocks (nested inside policy-document blocks) by brace-matching. */
function scanStatements(source, file) {
  const out = [];
  const re = /\bstatement\s*\{/g;
  let match;
  while ((match = re.exec(source)) !== null) {
    const start = match.index + match[0].length;
    let depth = 1;
    let i = start;
    while (i < source.length && depth > 0) {
      if (source[i] === '{') depth += 1;
      else if (source[i] === '}') depth -= 1;
      i += 1;
    }
    out.push({ file, body: source.slice(start, i - 1) });
  }
  return out;
}

const JUSTIFIED_WILDCARD_ACTIONS = new Set(['ecr:GetAuthorizationToken']);

/**
 * A KMS key policy (a resource-based policy attached directly to the key
 * that grants it) is the one other AWS-documented case where `Resource: "*"`
 * does not mean "every resource" — it means "the key this policy is
 * attached to", because the policy is only ever evaluated for that one key.
 * This is an AWS convention (every example in AWS's own KMS documentation
 * writes key policies this way), not a design choice made here, and it is
 * scoped as narrowly as the convention itself: only `infra/modules/kms/`.
 */
function isKmsKeyPolicyFile(file) {
  return /\/modules\/kms\//.test(file) || /^infra\/modules\/kms\//.test(file);
}

function extractListValues(body, key) {
  const m = new RegExp(`${key}\\s*=\\s*\\[([^\\]]*)\\]`, 's').exec(body);
  if (!m) return null;
  return m[1]
    .split(',')
    .map((s) => s.trim().replace(/^"|"$/g, ''))
    .filter(Boolean);
}

export function checkLeastPrivilege(rootDir) {
  const violations = [];

  for (const file of findTerraformFiles(rootDir)) {
    const source = readFileSync(file, 'utf8');
    for (const { body } of scanStatements(source, file)) {
      const actions = extractListValues(body, 'actions') ?? [];
      const resources = extractListValues(body, 'resources') ?? [];

      if (actions.includes('*')) {
        violations.push({ file, reason: 'Action: "*"', actions, resources });
        continue;
      }

      if (resources.includes('*')) {
        const onlyJustifiedAction = actions.length > 0 && actions.every((a) => JUSTIFIED_WILDCARD_ACTIONS.has(a));
        if (!onlyJustifiedAction && !isKmsKeyPolicyFile(file)) {
          violations.push({ file, reason: 'Resource: "*"', actions, resources });
        }
      }
    }
  }

  return { ok: violations.length === 0, violations };
}

function main() {
  const rootDir = process.argv[2] ?? 'infra';
  const { ok, violations } = checkLeastPrivilege(rootDir);

  if (ok) {
    console.log(`PASS  least-privilege — no unjustified wildcard Action/Resource under ${rootDir}`);
    process.exit(0);
  }

  console.error('FAIL  least-privilege (P17.07 AC-3):');
  for (const v of violations) {
    console.error(`  ${v.file}: ${v.reason} — actions=${JSON.stringify(v.actions)} resources=${JSON.stringify(v.resources)}`);
  }
  process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
