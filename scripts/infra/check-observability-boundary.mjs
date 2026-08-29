#!/usr/bin/env node
/**
 * P17.12 AC-5 / NG2 — zero alarm and zero dashboard resources anywhere under
 * `infra/`. Alarms, dashboards and runbooks are P16's; this epic creates
 * only the substrate (log groups, metric namespace, alarm notification
 * target) they attach to.
 */
import { scanDirectory } from './lib/hcl-scan.mjs';

const FORBIDDEN_TYPES = [
  /^aws_cloudwatch_metric_alarm$/,
  /^aws_cloudwatch_composite_alarm$/,
  /^aws_cloudwatch_dashboard$/,
  /^aws_cloudwatch_metric_stream$/,
];

export function checkObservabilityBoundary(rootDir) {
  const blocks = scanDirectory(rootDir).filter((b) => b.kind === 'resource');
  const violations = blocks
    .filter((b) => FORBIDDEN_TYPES.some((re) => re.test(b.type)))
    .map((b) => ({ file: b.file, type: b.type, name: b.name }));

  return { ok: violations.length === 0, violations };
}

function main() {
  const rootDir = process.argv[2] ?? 'infra';
  const { ok, violations } = checkObservabilityBoundary(rootDir);

  if (ok) {
    console.log(`PASS  observability-boundary — no alarm or dashboard resource under ${rootDir}`);
    process.exit(0);
  }

  console.error('FAIL  observability-boundary — P17.12 creates substrate only, alarms/dashboards belong to P16:');
  for (const v of violations) {
    console.error(`  ${v.file}: resource "${v.type}" "${v.name}"`);
  }
  process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
