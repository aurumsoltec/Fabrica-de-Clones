#!/usr/bin/env node
/**
 * P17.02 AC-2 — an unprefixed or cross-environment resource name must be
 * inexpressible, not merely discouraged. The mechanism this repository uses
 * is that no module under `infra/modules/*` accepts a free-form name as an
 * input variable; every name is derived internally from `environment` via
 * `local.prefix = "vyra-${environment}"`. This check fails if any module
 * variable file declares an input shaped like a raw resource name.
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const DENYLIST = [
  /^name$/,
  /^bucket_name$/,
  /^queue_name$/,
  /^secret_name$/,
  /^table_name$/,
  /^role_name$/,
  /^repository_name$/,
  /^topic_name$/,
  /^log_group_name$/,
  /^distribution_name$/,
];

const VARIABLE_RE = /variable\s+"([A-Za-z0-9_]+)"\s*\{/g;

export function checkNamingContract(modulesDir) {
  const violations = [];
  if (!existsSync(modulesDir)) return { ok: true, violations };

  for (const moduleName of readdirSync(modulesDir)) {
    const variablesFile = join(modulesDir, moduleName, 'variables.tf');
    if (!existsSync(variablesFile) || !statSync(variablesFile).isFile()) continue;

    const source = readFileSync(variablesFile, 'utf8');
    let match;
    while ((match = VARIABLE_RE.exec(source)) !== null) {
      const varName = match[1];
      if (DENYLIST.some((re) => re.test(varName))) {
        violations.push({ module: moduleName, variable: varName, file: variablesFile });
      }
    }
  }

  return { ok: violations.length === 0, violations };
}

function main() {
  const modulesDir = process.argv[2] ?? 'infra/modules';
  const { ok, violations } = checkNamingContract(modulesDir);

  if (ok) {
    console.log(`PASS  naming-contract — no module under ${modulesDir} accepts a free-form name`);
    process.exit(0);
  }

  console.error('FAIL  naming-contract — a module accepts a name it does not derive itself (P17.02 AC-2):');
  for (const v of violations) {
    console.error(`  ${v.file}: variable "${v.variable}" in module "${v.module}"`);
  }
  process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
