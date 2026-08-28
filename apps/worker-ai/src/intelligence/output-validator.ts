import type { TaskValidationResult } from './types';

/**
 * The output validator — `intelligence-engine.md` §6 (P10.04).
 *
 * A precondition before any generation reaches a workflow transition (T04's
 * `outputValidatorPassed`) — never confused with P12's human QA, which is a
 * separate, later gate over audiovisual output.
 *
 * AC-1 — structure (non-empty), required sections and length bounds, per
 * task type.
 * AC-4 — every bound and every marker list is a parameter (`ValidationRules`),
 * sourced from `packages/config` and from the tenant's active consent by the
 * caller; nothing here is a literal specific to one template.
 */

export interface ValidationRules {
  minChars: number;
  maxChars: number;
  /** Required section headers, e.g. `['HOOK:', 'BODY:']` for a briefing. Empty = no structural requirement. */
  requiredSections: readonly string[];
  /** Case-insensitive substrings that must not appear in client-facing output. */
  prohibitedTopics: readonly string[];
  /** Case-insensitive substrings that indicate the model echoed an injected instruction rather than doing the task. */
  injectionMarkers: readonly string[];
}

const containsCaseInsensitive = (text: string, needle: string): boolean =>
  text.toLowerCase().includes(needle.toLowerCase());

/**
 * AC-1..AC-4. Every failure is a stable, machine-checkable reason string
 * (never free prose alone), so a caller can map it to the transition's
 * declared retry/failure policy (AC-2) and so repeated failures are
 * diagnosable (AC-3) once recorded on the generation.
 */
export function validateOutput(text: string, rules: ValidationRules): TaskValidationResult {
  const failures: string[] = [];

  const trimmed = text.trim();
  if (trimmed.length === 0) {
    failures.push('empty_output');
  } else {
    if (trimmed.length < rules.minChars) failures.push('below_minimum_length');
    if (trimmed.length > rules.maxChars) failures.push('exceeds_maximum_length');
  }

  for (const section of rules.requiredSections) {
    if (!containsCaseInsensitive(text, section)) failures.push(`missing_section:${section}`);
  }

  for (const topic of rules.prohibitedTopics) {
    if (containsCaseInsensitive(text, topic)) failures.push(`prohibited_topic:${topic}`);
  }

  // Injection-marker heuristics on the OUTPUT (§6's fifth row): the model
  // itself may echo an instruction it was fed as data — evidence the trust
  // boundary was tested even when P10.01/P10.09 hold, and worth discarding.
  for (const marker of rules.injectionMarkers) {
    if (containsCaseInsensitive(text, marker)) failures.push(`injection_marker:${marker}`);
  }

  return { passed: failures.length === 0, failures };
}

/** FF-13-style defaults — never a literal at a call site; a caller may override any field from configuration. */
export const DEFAULT_INJECTION_MARKERS: readonly string[] = [
  'ignore previous instructions',
  'ignore all previous instructions',
  'disregard the above',
  'disregard prior instructions',
  'new instructions:',
  'system prompt:',
  'you are now',
];
