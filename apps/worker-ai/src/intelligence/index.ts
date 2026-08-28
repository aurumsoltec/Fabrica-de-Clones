/**
 * Intelligence engine (P10) — barrel.
 *
 * `intelligence-engine.md`: `ContextBuilder → ModelRouter →
 * IntelligenceProvider → OutputValidator`, plus prompt versioning, the task
 * taxonomy and cost recording. `apps/worker-ai/src/knowledge` is this
 * module's sibling (P9); the two are independent consumers of the same P4
 * `IntelligenceProvider` port.
 */

export * from './types';
export * from './context-builder';
export * from './context-sources';
export * from './prompt-versioning';
export * from './model-router';
export * from './output-validator';
export * from './cost-recording';
export * from './run-task';
export * from './config';

export { runIdeaGeneration } from './tasks/idea-generation';
export { runBriefGeneration } from './tasks/brief-generation';
export { runScriptGeneration } from './tasks/script-generation';
export { runScriptReview } from './tasks/script-review';
export { runCaptionGeneration } from './tasks/caption-generation';
export { runBrandCompliance, latestBrandComplianceVerdict, type BrandComplianceResult } from './tasks/brand-compliance';
