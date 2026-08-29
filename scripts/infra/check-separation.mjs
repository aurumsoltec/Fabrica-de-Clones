#!/usr/bin/env node
/**
 * NFR-12 / P17.02 AC-3, AC-4 — no environment grants another access to its
 * database, bucket, queue, secret, credential, token or key.
 *
 * `infra/modules/*` is the *shared* module set every environment
 * instantiates (P17.02 AC-1) — a module is applied once per environment with
 * a different `var.environment` each time, so a module that ever hardcodes a
 * literal environment name has leaked that one environment's resources into
 * every environment it is applied to. That is exactly the class of mistake
 * NFR-12 forbids, and it is detectable statically: every environment-scoped
 * identifier in a shared module must be built from `var.environment` (or
 * `local.prefix`), never spelled out.
 *
 * `infra/environments/<env>/**` and `infra/bootstrap/**` are excluded: those
 * roots legitimately name their own concrete environment (backend bucket
 * names, tfvars).
 */
import { readFileSync } from 'node:fs';
import { findTerraformFiles } from './lib/hcl-scan.mjs';

const ENVIRONMENTS = ['development', 'staging', 'production'];
const HARDCODED_RE = new RegExp(`vyra[/-](${ENVIRONMENTS.join('|')})[/-]`, 'g');

export function checkSeparation(modulesDir) {
  const violations = [];

  for (const file of findTerraformFiles(modulesDir)) {
    const source = readFileSync(file, 'utf8');
    const lines = source.split('\n');

    lines.forEach((line, idx) => {
      let match;
      const re = new RegExp(HARDCODED_RE);
      while ((match = re.exec(line)) !== null) {
        const hardcodedEnv = match[1];
        for (const otherEnv of ENVIRONMENTS) {
          if (otherEnv === hardcodedEnv) continue;
          violations.push({
            file,
            line: idx + 1,
            hardcodedEnv,
            otherEnv,
            snippet: line.trim(),
          });
        }
      }
    });
  }

  return { ok: violations.length === 0, violations };
}

function main() {
  const modulesDir = process.argv[2] ?? 'infra/modules';
  const { ok, violations } = checkSeparation(modulesDir);

  if (ok) {
    console.log(`PASS  separation — no shared module under ${modulesDir} hardcodes an environment name (NFR-12)`);
    process.exit(0);
  }

  // De-duplicate by (file, line) for the human-readable report — the
  // per-otherEnv pairing above is what a consuming test asserts against.
  const seen = new Set();
  console.error('FAIL  separation — a shared module hardcodes an environment name, leaking it into every other environment that applies the module:');
  for (const v of violations) {
    const key = `${v.file}:${v.line}`;
    if (seen.has(key)) continue;
    seen.add(key);
    console.error(`  ${v.file}:${v.line}: hardcodes "${v.hardcodedEnv}" — leaks into ${ENVIRONMENTS.filter((e) => e !== v.hardcodedEnv).join(', ')}: ${v.snippet}`);
  }
  process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
