#!/usr/bin/env node
/**
 * ADR-0019 / P17.02 AC-6 — `sa-east-1` is the only sanctioned region.
 *
 * `us-east-1` is the one recorded exception: CloudFront's ACM certificate
 * must be requested there regardless of the stack's own region (an AWS
 * product constraint — see infra/modules/cloudfront's header comment). This
 * check accepts `us-east-1` only when it appears as the value of a provider
 * alias literally named `us_east_1`; any other occurrence of any region
 * other than `sa-east-1` fails, naming the file and the value found
 * (EX-P17-09).
 */
import { readFileSync } from 'node:fs';
import { findTerraformFiles } from './lib/hcl-scan.mjs';

const SANCTIONED = 'sa-east-1';
const CLOUDFRONT_CERT_EXCEPTION = 'us-east-1';

// AWS region shape: <geo>-<direction>-<n>, e.g. sa-east-1, us-east-1, eu-west-2.
const REGION_LITERAL_RE = /"([a-z]{2}-[a-z]+-\d)"/g;

export function checkRegion(rootDir) {
  const violations = [];

  for (const file of findTerraformFiles(rootDir)) {
    const source = readFileSync(file, 'utf8');
    const lines = source.split('\n');

    lines.forEach((line, idx) => {
      let match;
      const re = new RegExp(REGION_LITERAL_RE);
      while ((match = re.exec(line)) !== null) {
        const region = match[1];
        if (region === SANCTIONED) continue;

        if (region === CLOUDFRONT_CERT_EXCEPTION) {
          // Sanctioned only on a line naming the us_east_1 provider alias
          // (`alias = "us_east_1"` or `region = "us-east-1"` inside that
          // provider block) — approximated here by requiring the exact
          // string "us_east_1" to appear somewhere in a 3-line window, which
          // is how every legitimate use in this tree is written.
          const window = lines.slice(Math.max(0, idx - 2), idx + 1).join('\n');
          if (window.includes('us_east_1')) continue;
        }

        violations.push({ file, line: idx + 1, region });
      }
    });
  }

  return { ok: violations.length === 0, violations };
}

function main() {
  const rootDir = process.argv[2] ?? 'infra';
  const { ok, violations } = checkRegion(rootDir);

  if (ok) {
    console.log(`PASS  region — every resource under ${rootDir} targets ${SANCTIONED} (ADR-0019)`);
    process.exit(0);
  }

  console.error(`FAIL  region — ${violations.length} occurrence(s) outside ${SANCTIONED}:`);
  for (const v of violations) {
    console.error(`  ${v.file}:${v.line}: region "${v.region}" (ADR-0019 fixes ${SANCTIONED})`);
  }
  process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
