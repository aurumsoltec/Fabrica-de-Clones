import type { TaskName } from '@vyra/contracts';

/**
 * Shared intelligence-engine types (P10) — `intelligence-engine.md` §1-§7.
 */

/** One labeled block of the data region (P10.01 AC-3 — tagged with provenance). */
export interface DataRegionSection {
  /** Provenance tag, e.g. `content_request`, `identity:brand`, `knowledge_chunk:<sourceId>`. */
  label: string;
  text: string;
}

/** The result of the sole prompt-assembly path (P10.01 AC-1, AC-2). */
export interface AssembledContext {
  /** VYRA-authored instruction text only — byte-identical to the active `PromptVersion.body` (FF-27). */
  instructions: string;
  /** The data region — client and retrieved content, never interpolated into `instructions`. */
  input: string;
  /** AC-5 — recorded, never silent. */
  truncated: boolean;
}

/** Persisted provenance for one generation (P10.01 §4, P10.02 AC-2, P10.03 AC-3). */
export interface ContextSnapshotRecord {
  id: string;
  promptVersionId: string;
  modelPolicyId: string;
  resolvedModelRef: string;
  retrievalTraceId: string | null;
  truncated: boolean;
}

export interface TaskRunResult {
  task: TaskName;
  text: string;
  contextSnapshotId: string;
  promptVersionId: string;
  modelPolicyId: string;
  resolvedModelRef: string;
  retrievalTraceId: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  validation: TaskValidationResult;
}

export interface TaskValidationResult {
  passed: boolean;
  /** Empty when `passed`. Machine-checkable reasons, never free prose alone (P10.04 AC-3). */
  failures: string[];
}
