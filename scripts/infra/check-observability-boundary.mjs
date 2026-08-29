#!/usr/bin/env node
/**
 * P17.12 AC-5 / NG2 — zero alarm and zero dashboard resources inside the
 * P17.12 substrate module itself (`infra/modules/observability`): that
 * module creates only log groups, the metric namespace and the alarm
 * notification target. P16 owns the alarms (`infra/modules/alarms`, P16.02)
 * and dashboards (`infra/modules/dashboards`, P16.08) that attach to that
 * substrate — this check's scope narrowed to the substrate module itself
 * once those modules existed, rather than forbidding the resource types
 * everywhere under `infra/` forever.
 */
import { scanDirectory } from './lib/hcl-scan.mjs';

const FORBIDDEN_TYPES = [
  /^aws_cloudwatch_metric_alarm$/,
  /^aws_cloudwatch_composite_alarm$/,
  /^aws_cloudwatch_dashboard$/,
  /^aws_cloudwatch_metric_stream$/,
];

/** Scans exactly `rootDir` — the caller decides which directory is "the substrate module". */
export function checkObservabilityBoundary(rootDir) {
  const blocks = scanDirectory(rootDir).filter((b) => b.kind === 'resource');
  const violations = blocks
    .filter((b) => FORBIDDEN_TYPES.some((re) => re.test(b.type)))
    .map((b) => ({ file: b.file, type: b.type, name: b.name }));

  return { ok: violations.length === 0, violations };
}

function main() {
  // Default target narrowed to the substrate module itself once P16.02
  // (`infra/modules/alarms`) and P16.08 (`infra/modules/dashboards`)
  // existed — see this file's own doc comment.
  const rootDir = process.argv[2] ?? 'infra/modules/observability';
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
