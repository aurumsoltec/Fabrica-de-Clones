import { z } from 'zod';

/**
 * `GET /control/provider-health` / `GET /control/provider-balance`
 * (`api-contracts.md` §5) — ADR-0036, P15.18. A generic, non-vendor-specific
 * projection: `provider_operational_snapshot` carries the same shape for
 * every platform provider, never a vendor-typed schema.
 *
 * `status` is `'mock' | 'unknown'` today (never a fabricated `'healthy'`):
 * derived from `PROVIDER_MODE`, since no per-vendor health-check capability
 * exists yet in `packages/providers` — a disclosed, genuine limit. `balance*`
 * follows the `provider_cost_entry` GATE-COST01 convention: `null` is
 * always paired with a reason, never a fabricated figure.
 */
export const providerOperationalSnapshotSchema = z.object({
  provider: z.string(),
  providerMode: z.enum(['mock', 'live']),
  status: z.string(),
  observedAt: z.string().datetime({ offset: true }),
  balanceMicros: z.string().nullable(),
  balanceCurrency: z.string().nullable(),
  balanceReason: z.string().nullable(),
  capabilityNote: z.string(),
});
export type ProviderOperationalSnapshotView = z.infer<typeof providerOperationalSnapshotSchema>;

export const controlProviderHealthResponseSchema = z.object({
  data: z.array(providerOperationalSnapshotSchema),
});
export type ControlProviderHealthResponse = z.infer<typeof controlProviderHealthResponseSchema>;

/** Same rows, same source — `GET /control/provider-balance` is the balance-focused read of the identical projection. */
export const controlProviderBalanceResponseSchema = controlProviderHealthResponseSchema;
export type ControlProviderBalanceResponse = ControlProviderHealthResponse;
