import { recordTenantProviderCost, type TenantTransaction } from '@vyra/database';
import type { ModelResponse } from '@vyra/contracts';

/**
 * LLM token cost recording — `intelligence-engine.md` §7, FR-PC02 (P10.07).
 *
 * AC-1 — every generation writes a `provider_cost_entry`; `provider_ref` is
 * the `context_snapshot.id` (P6.04's uniqueness key is `(provider,
 * provider_ref, cost_type)`), which ties the cost row to the exact context
 * and resolved model that produced it without needing a `generation_attempt`
 * row — the `generation_attempt` table is T08-T12's voice/video pipeline
 * (`kind` is `'voice' | 'video'` only); an LLM task is not one of those, so
 * `generationAttemptId` stays null here, same as any platform-level cost.
 * AC-2 — GATE-COST01 is `recordTenantProviderCost`'s own invariant (P6.04):
 * a null `amountMicros` is only ever accepted alongside an explicit reason.
 * When the provider response carries no token counts, this records exactly
 * that — never an estimate.
 * AC-3 — this calls the P6.04 ledger directly; nothing here ever touches
 * `usage_ledger_entry` (module 19 invariant already enforced there).
 */

export interface RecordLlmCostInput {
  contextSnapshotId: string;
  resolvedModelRef: string;
  response: ModelResponse;
  /** ISO 4217. Configuration, never a literal — mirrors `usage`'s own currency handling. */
  currency: string;
}

export async function recordLlmCost(tx: TenantTransaction, input: RecordLlmCostInput) {
  const { inputTokens, outputTokens } = input.response;
  const hasTokenCounts = typeof inputTokens === 'number' && typeof outputTokens === 'number';

  if (!hasTokenCounts) {
    return recordTenantProviderCost(tx, {
      provider: 'llm',
      costType: 'llm_tokens',
      providerRef: input.contextSnapshotId,
      currency: input.currency,
      source: 'estimated',
      costUnavailableReason: `provider response for modelRef "${input.resolvedModelRef}" carried no token counts`,
    });
  }

  // Token *counts* are known; converting them to a currency amount needs a
  // per-token price, which is operational configuration (`provider_price`,
  // `provider-cost-ledger.md` §4) not yet wired to a live LLM vendor (P10.03
  // "Out of scope: choosing specific vendors"). Recording the gap here is
  // GATE-COST01's discipline, not a shortcut: the token counts themselves are
  // preserved by the caller on `context_snapshot`/generation provenance, and
  // this entry's reason names exactly what is missing to price them.
  return recordTenantProviderCost(tx, {
    provider: 'llm',
    costType: 'llm_tokens',
    providerRef: input.contextSnapshotId,
    currency: input.currency,
    source: 'estimated',
    costUnavailableReason:
      `token counts (input=${inputTokens}, output=${outputTokens}) are known but no ` +
      `provider_price rate is configured for modelRef "${input.resolvedModelRef}" (GATE-COST01)`,
  });
}
