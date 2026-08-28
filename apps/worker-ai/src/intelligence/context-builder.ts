import type { DataRegionSection, AssembledContext } from './types';

/**
 * The context builder — `intelligence-engine.md` §4, §4.1 (P10.01).
 *
 * `assembleContext` is the **sole** path that produces the `{ instructions,
 * input }` pair handed to `IntelligenceProvider.complete` (AC-1). FF-27's
 * static half greps for any other file constructing that pair; this module's
 * path is the one sanctioned writer, the same shape FF-06 uses for
 * `content_item.state` (`content-item-write-authority.mjs`).
 *
 * AC-2 — the trust boundary is structural, not delimiter-based: `instructions`
 * and `input` are two distinct fields on `ModelRequest` (`packages/contracts`),
 * never one concatenated string a document could forge a boundary inside.
 * `instructions` is assigned **only** from the caller's `templateBody`
 * (the active `PromptVersion.body`) and is never concatenated with any
 * section's text — RISK-06's mitigation holds by construction: there is no
 * code path in this function that can copy `sections[].text` into
 * `instructions`.
 *
 * AC-3 — every section is labeled with its provenance (`content_request`,
 * `identity:<element>`, `knowledge_chunk:<sourceId>`, ...); nothing enters the
 * data region untagged.
 *
 * AC-4 — deterministic: given the same `templateBody` and the same ordered
 * `sections`, the output is byte-identical. No `Date.now`, no `Math.random`,
 * no map/set iteration order dependency — `sections` is an array the caller
 * already ordered.
 *
 * AC-5 — `maxDataRegionChars` is caller-supplied configuration (FF-13); a
 * section that would exceed it is dropped rather than silently truncated
 * mid-text, and `truncated` reports that it happened. Sections are assumed
 * pre-ordered by priority (most important first) so the same section is
 * always the one dropped for the same input — determinism holds under
 * truncation too.
 */
export interface AssembleContextParams {
  /** The active `PromptVersion.body` — trusted, VYRA-authored, never mutated here. */
  templateBody: string;
  /** Pre-ordered, most important first. */
  sections: readonly DataRegionSection[];
  maxDataRegionChars: number;
}

const SECTION_HEADER = (label: string): string => `--- [${label}] ---\n`;

export function assembleContext(params: AssembleContextParams): AssembledContext {
  const instructions = params.templateBody;

  let truncated = false;
  const parts: string[] = [];
  let used = 0;

  for (const section of params.sections) {
    const block = `${SECTION_HEADER(section.label)}${section.text}\n`;
    if (used + block.length > params.maxDataRegionChars) {
      truncated = true;
      continue; // a later, lower-priority section might still fit within budget alone; skip, don't abort.
    }
    parts.push(block);
    used += block.length;
  }

  return { instructions, input: parts.join(''), truncated };
}
