import { randomUUID } from 'node:crypto';
import type { TenantTransaction } from '@vyra/database';
import type { IntelligenceProvider } from '@vyra/providers';
import { activeElementVersions, loadActiveIdentitySections, loadScriptSection } from '../context-sources';
import { runTask } from '../run-task';
import type { IntelligenceConfig } from '../config';
import type { TaskRunResult } from '../types';

/**
 * `TASK_BRAND_COMPLIANCE` — `intelligence-engine.md` §2, FR-AP03 (P10.06).
 *
 * AC-1 — evaluates the script against the tenant's `brand`/`behavioral`
 * `identity_version` rows (P5.03) — the only rule store this codebase has.
 * AC-2, AC-4 — this task never *decides* T05; it only produces a verdict.
 * The G-4 guard already in `t01-t07.ts` ("a system actor must carry a passed
 * check") is what actually blocks AUTO approval — this task supplies the
 * input that guard reads, and cannot itself be bypassed by policy
 * configuration because nothing in `model_policy`/tenant config selects
 * whether it runs; a caller either calls it or does not, same as any human
 * approval step it is never a substitute for.
 * AC-3 — verdict and the exact rule versions used are recorded on
 * `brand_compliance_check`, append-only (migration 0025).
 */
export interface BrandComplianceResult {
  verdict: 'pass' | 'fail';
  checkId: string;
  taskResult: TaskRunResult;
}

const OUTPUT_PATTERN = {
  pass: /\bpass\b/i,
  fail: /\bfail\b/i,
} as const;

/** Deliberately conservative: an ambiguous or missing verdict never reads as a pass. */
function parseVerdict(text: string): 'pass' | 'fail' {
  const hasFail = OUTPUT_PATTERN.fail.test(text);
  const hasPass = OUTPUT_PATTERN.pass.test(text);
  return hasPass && !hasFail ? 'pass' : 'fail';
}

export async function runBrandCompliance(params: {
  tx: TenantTransaction;
  provider: IntelligenceProvider;
  contentItemId: string;
  scriptId: string;
  channel: string;
  objective: string;
  config: IntelligenceConfig;
}): Promise<BrandComplianceResult> {
  const { tx } = params;
  const [scriptSection, identity] = await Promise.all([
    loadScriptSection(tx, params.scriptId),
    loadActiveIdentitySections(tx),
  ]);

  const ruleVersions = activeElementVersions(identity.refs, ['brand', 'behavioral']);

  const taskResult = await runTask({
    task: 'TASK_BRAND_COMPLIANCE',
    tx,
    provider: params.provider,
    contentItemId: params.contentItemId,
    channel: params.channel,
    objective: params.objective,
    qualityProfile: params.config.defaultQualityProfile,
    environment: params.config.environment,
    sections: [scriptSection, ...identity.sections.filter((s) => s.label === 'identity:brand' || s.label === 'identity:behavioral')],
    identityVersionRefs: identity.refs.map((r) => ({ element: r.element, versionId: r.versionId })),
    maxDataRegionChars: params.config.maxDataRegionChars,
    currency: params.config.currency,
    metricNamespace: params.config.metricNamespace,
    validationRules: {
      minChars: 4,
      maxChars: 4_000,
      requiredSections: [],
      prohibitedTopics: [],
      injectionMarkers: params.config.injectionMarkers,
    },
  });

  // AC-2 — an invalid/failed generation is never read as a pass (fail closed).
  const verdict = taskResult.validation.passed ? parseVerdict(taskResult.text) : 'fail';

  const checkId = randomUUID();
  await tx.client.query(
    `INSERT INTO brand_compliance_check (id, tenant_id, script_id, verdict, rule_versions, findings)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)`,
    [checkId, tx.tenantId, params.scriptId, verdict, JSON.stringify(ruleVersions), JSON.stringify(taskResult.validation.failures)],
  );

  return { verdict, checkId, taskResult };
}

/** AC-4 — reads the most recent verdict; used by whatever drives T05, never overridable by tenant policy. */
export async function latestBrandComplianceVerdict(
  tx: TenantTransaction,
  scriptId: string,
): Promise<'pass' | 'fail' | null> {
  const result = await tx.client.query<{ verdict: 'pass' | 'fail' }>(
    `SELECT verdict FROM brand_compliance_check
      WHERE tenant_id = $1 AND script_id = $2
      ORDER BY checked_at DESC LIMIT 1`,
    [tx.tenantId, scriptId],
  );
  return result.rows[0]?.verdict ?? null;
}
