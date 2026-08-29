/**
 * P16.08 — "Dashboard-inventory test asserting six dashboards exist and
 * that every widget references a metric name emitted by P16.01." (AC-1, AC-2)
 *
 * Reads `packages/observability/src/metrics.ts`'s `METRIC_CATALOG` calls
 * directly from source (no build step needed, and no second, driftable
 * copy of the name list) to validate every custom-namespace metric name a
 * dashboard widget references.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scanDirectory } from './hcl-scan.mjs';

export const OBSERVABILITY_MD_DASHBOARDS = [
  'pipeline_health',
  'provider_health',
  'commercial',
  'platform',
  'security',
  'governance',
];

/** Native AWS/CWAgent namespaces are not part of the Vyra custom catalog and need no cross-check. */
const NATIVE_NAMESPACES = new Set(['AWS/EC2', 'AWS/RDS', 'AWS/SQS', 'CWAgent']);

export function extractMetricCatalogNames(repoRoot) {
  const metricsPath = join(repoRoot, 'packages', 'observability', 'src', 'metrics.ts');
  const source = readFileSync(metricsPath, 'utf8');
  const names = [];
  const re = /\bmetric\(\s*'([a-z0-9_.]+)'/g;
  let match;
  while ((match = re.exec(source)) !== null) names.push(match[1]);
  return names;
}

/**
 * Extracts every `[local.ns, "metric.name", ...]`-shaped metric reference
 * from a dashboard resource body — the HCL literal arrays this module's
 * widgets use. A leading namespace of a known native AWS/CWAgent namespace
 * is skipped (not a custom Vyra metric); a leading `local.ns`/
 * `var.metric_namespace` reference is followed by the metric name string
 * this function returns.
 */
function extractCustomMetricNames(body) {
  const names = [];
  const arrayRe = /\[\s*(local\.ns|var\.metric_namespace|"[^"]*")\s*,\s*"([a-z0-9_.]+)"/g;
  let match;
  while ((match = arrayRe.exec(body)) !== null) {
    const namespaceRef = match[1];
    if (namespaceRef.startsWith('"') && NATIVE_NAMESPACES.has(namespaceRef.slice(1, -1))) continue;
    names.push(match[2]);
  }
  return names;
}

/**
 * @param {string} dashboardsModuleDir
 * @param {string} repoRoot
 * @returns {{ ok: boolean, violations: string[] }}
 */
export function checkDashboardInventory(dashboardsModuleDir, repoRoot) {
  const violations = [];
  const catalog = new Set(extractMetricCatalogNames(repoRoot));

  if (catalog.size === 0) {
    return { ok: false, violations: [`no metrics found in packages/observability/src/metrics.ts — cannot validate`] };
  }

  const blocks = scanDirectory(dashboardsModuleDir).filter((b) => b.kind === 'resource' && b.type === 'aws_cloudwatch_dashboard');

  const definedNames = new Set(blocks.map((b) => b.name));
  for (const expected of OBSERVABILITY_MD_DASHBOARDS) {
    if (!definedNames.has(expected)) {
      violations.push(`observability.md §5 dashboard "${expected}" is not defined`);
    }
  }
  for (const name of definedNames) {
    if (!OBSERVABILITY_MD_DASHBOARDS.includes(name)) {
      violations.push(`"${name}" is defined but is not one of observability.md §5's six dashboards`);
    }
  }

  for (const block of blocks) {
    const referenced = extractCustomMetricNames(block.body);
    for (const name of referenced) {
      if (!catalog.has(name)) {
        violations.push(`dashboard "${block.name}" references "${name}", which is not in METRIC_CATALOG (packages/observability/src/metrics.ts)`);
      }
    }
    // AC-4 — no target line for a success metric: CloudWatch draws one via
    // a widget's `annotations.horizontal`/`vertical` array.
    if (/"annotations"\s*:/.test(block.body) || /annotations\s*=/.test(block.body)) {
      violations.push(`dashboard "${block.name}" defines an annotations block — no target line is permitted (prd.md §11, OQ-03)`);
    }
  }

  return { ok: violations.length === 0, violations };
}
