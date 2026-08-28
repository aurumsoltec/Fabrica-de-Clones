import type { TenantTransaction } from '@vyra/database';
import type { VideoProvider } from '@vyra/providers';
import type { ProviderJobRef, ProviderJobState } from '@vyra/contracts';

/**
 * Polling — the authoritative completion path — and webhook handling as an
 * accelerator only. `provider-architecture.md` §7, §8; ADR-0031 (P11.05).
 *
 * AC-1 — resolves render status by polling `VideoProvider.poll`; this is the
 * function both the scheduled reconciliation pass (`@vyra/database`'s `render-reconciliation.ts`)
 * and a webhook-triggered check call.
 * AC-2, ADR-0031 — `onVerifiedWebhookHint` never writes a status itself; its
 * entire body is "poll now" — the same function AC-1 already names, so a
 * forged or malformed webhook payload has no path to influence anything
 * beyond triggering an ordinary poll.
 * AC-4 (P11.05) — GATE-HG04: this module works identically whether webhooks
 * exist or not; a webhook is purely a latency optimisation over the same
 * poll.
 */

export async function pollRenderStatus(
  provider: VideoProvider,
  ref: ProviderJobRef,
): Promise<ProviderJobState> {
  return provider.poll(ref);
}

/**
 * ADR-0031 — "A verified webhook triggers an immediate status check rather
 * than supplying the status directly." The webhook's own claimed status is
 * deliberately not a parameter: nothing here could act on it even if a
 * caller passed it in.
 */
export async function onVerifiedWebhookHint(
  provider: VideoProvider,
  ref: ProviderJobRef,
): Promise<ProviderJobState> {
  return pollRenderStatus(provider, ref);
}

/** The render attempt shape the reconciler and the webhook handler both need. */
export interface RenderAttemptRow {
  id: string;
  providerJobId: string;
}

export async function findRenderingAttempt(
  tx: TenantTransaction,
  attemptId: string,
): Promise<RenderAttemptRow | null> {
  const result = await tx.client.query<{ id: string; provider_job_id: string | null; status: string }>(
    `SELECT id, provider_job_id, status FROM generation_attempt
      WHERE tenant_id = $1 AND id = $2 AND kind = 'video'`,
    [tx.tenantId, attemptId],
  );
  const row = result.rows[0];
  if (!row || row.status !== 'submitted' || !row.provider_job_id) return null;
  return { id: row.id, providerJobId: row.provider_job_id };
}
