import { z } from 'zod';

/**
 * `api-contracts.md` §3.5 (`GET /usage/current-cycle`, `GET /subscription`)
 * and §5 (`/control/plans`, `/control/subscriptions`, `/control/usage*`,
 * `/control/provider-costs`). Module 16 `plans` / module 17 `subscription`
 * (`architecture.md` §4) already have a full read/write domain layer
 * (`packages/database/src/subscription/operations.ts`,
 * `packages/database/src/usage/*`) with no HTTP surface — this is that
 * surface, materializing what `api-contracts.md` already fixes.
 */

// ── plan ─────────────────────────────────────────────────────────────────

export const planViewSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  minutesPerCycle: z.number().int().nullable(),
  minimumBillableSeconds: z.number().int(),
  features: z.record(z.unknown()),
});
export type PlanView = z.infer<typeof planViewSchema>;

// ── subscription ─────────────────────────────────────────────────────────

export const subscriptionStatusSchema = z.enum(['active', 'suspended', 'cancelled']);
export const paymentStatusSchema = z.enum(['pending', 'paid', 'overdue', 'suspended']);

export const subscriptionViewSchema = z.object({
  id: z.string().uuid(),
  planId: z.string().uuid(),
  status: subscriptionStatusSchema,
  paymentStatus: paymentStatusSchema,
  customMinutesPerCycle: z.number().int().nullable(),
  externalPaymentRef: z.string().nullable(),
  notes: z.string().nullable(),
  createdAt: z.string().datetime({ offset: true }),
});
export type SubscriptionView = z.infer<typeof subscriptionViewSchema>;

/** `GET /subscription` (portal) — FR-BL01: "offers no payment action". */
export const portalSubscriptionResponseSchema = z.object({
  plan: planViewSchema.nullable(),
  subscription: subscriptionViewSchema.nullable(),
});
export type PortalSubscriptionResponse = z.infer<typeof portalSubscriptionResponseSchema>;

export const createSubscriptionRequestSchema = z
  .object({
    tenantId: z.string().uuid(),
    planId: z.string().uuid(),
    customMinutesPerCycle: z.number().int().positive().optional(),
    externalPaymentRef: z.string().min(1).optional(),
    notes: z.string().min(1).optional(),
  })
  .strict();
export type CreateSubscriptionRequest = z.infer<typeof createSubscriptionRequestSchema>;

export const updatePaymentStatusRequestSchema = z
  .object({
    /**
     * Not named in api-contracts.md §5's prose ("body: paymentStatus,
     * externalRef, note"), but required in practice: `subscription` is
     * client-owned with RLS enforced (database-schema.md §2), so scoping the
     * update transaction to the right tenant needs it — the same explicit-
     * tenantId rule §4 states outright for every internal route, applied
     * here where the contract's own prose under-specified it.
     */
    tenantId: z.string().uuid(),
    paymentStatus: paymentStatusSchema,
    externalRef: z.string().min(1).optional(),
    note: z.string().min(1).optional(),
  })
  .strict();
export type UpdatePaymentStatusRequest = z.infer<typeof updatePaymentStatusRequestSchema>;

// ── usage ────────────────────────────────────────────────────────────────

/** FR-UC05/FF-07 — derived from the ledger fold, never a mutable counter. Absent balance (no entitlement yet) is `null`, never a fabricated zero. */
export const usageCycleResponseSchema = z.object({
  cycleId: z.string().uuid().nullable(),
  entitlementSeconds: z.number().int().nullable(),
  remainingSeconds: z.number().int().nullable(),
  cycleStart: z.string().datetime({ offset: true }).nullable(),
  cycleEnd: z.string().datetime({ offset: true }).nullable(),
});
export type UsageCycleResponse = z.infer<typeof usageCycleResponseSchema>;

export const usageLedgerEntryViewSchema = z.object({
  id: z.string().uuid(),
  cycleId: z.string().uuid(),
  entryType: z.enum(['reserve', 'commit', 'release', 'adjustment']),
  seconds: z.number().int(),
  direction: z.enum(['debit', 'credit']),
  reasonCode: z.string(),
  createdAt: z.string().datetime({ offset: true }),
  createdBy: z.string(),
  /**
   * P23.06 (ADR-0018, §33.5) — set on `commit` and its matching `release`;
   * lets the Control UI group the reserve/commit/release entries of one
   * generation attempt into a readable chain (`ReservationChain`,
   * EX-P23-17). The domain layer (`packages/database`'s `mapEntry`) already
   * carries both columns; this was simply not projected into the response
   * before — no new query, no new business logic.
   */
  generationAttemptId: z.string().uuid().nullable(),
  /** Set on `reserve` and its matching `release`. */
  reservationId: z.string().uuid().nullable(),
});
export type UsageLedgerEntryView = z.infer<typeof usageLedgerEntryViewSchema>;

export const controlUsageQuerySchema = z.object({
  tenantId: z.string().uuid(),
  cycleId: z.string().uuid().optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type ControlUsageQuery = z.infer<typeof controlUsageQuerySchema>;

/**
 * P15.17 AC-4 / ADR-0036 ("contracted_revenue") — `provider-cost-ledger.md`
 * §1's `contribution = revenue - provider_costs - allocable_infrastructure`,
 * computed only when an explicit `contracted_revenue_micros` and a complete,
 * currency-matching set of `provider_cost_entry` rows both exist for the
 * cycle. The `available: false` branch is not an error state — it is the
 * honest "not yet computable" result GATE-COST01/RISK-14 require, never a
 * fabricated zero.
 */
export const contributionViewSchema = z.discriminatedUnion('available', [
  z.object({
    available: z.literal(true),
    cycleId: z.string().uuid(),
    currency: z.string(),
    revenueMicros: z.string(),
    providerCostMicros: z.string(),
    infrastructureCostMicros: z.string(),
    contributionMicros: z.string(),
    hasEstimatedCost: z.boolean(),
  }),
  z.object({
    available: z.literal(false),
    cycleId: z.string().uuid(),
    reason: z.enum(['no_revenue', 'no_cost_data', 'currency_mismatch']),
  }),
]);
export type ContributionView = z.infer<typeof contributionViewSchema>;

export const controlUsageResponseSchema = z.object({
  balance: usageCycleResponseSchema,
  entries: z.array(usageLedgerEntryViewSchema),
  nextCursor: z.string().nullable(),
  /** `null` only when no cycle was resolved at all (no active subscription/cycle) — distinct from `available: false`. */
  contribution: contributionViewSchema.nullable(),
});
export type ControlUsageResponse = z.infer<typeof controlUsageResponseSchema>;

/**
 * `PATCH /control/billing-cycles/{id}/revenue` — the only write path for
 * `contracted_revenue_*` (ADR-0036). Both fields are required together,
 * matching `billing_cycle`'s own paired CHECK constraint: there is no way to
 * record "a currency but no amount" through this route.
 */
export const setContractedRevenueRequestSchema = z
  .object({
    tenantId: z.string().uuid(),
    amountMicros: z.string().regex(/^\d+$/, 'integer micros, never a float'),
    currency: z.string().length(3),
  })
  .strict();
export type SetContractedRevenueRequest = z.infer<typeof setContractedRevenueRequestSchema>;

/** `POST /control/usage/adjustments` — the only write path into the ledger outside the workflow engine (api-contracts.md §5). */
export const usageAdjustmentRequestSchema = z
  .object({
    tenantId: z.string().uuid(),
    cycleId: z.string().uuid(),
    seconds: z.number().int().positive(),
    direction: z.enum(['debit', 'credit']),
    reasonCode: z.string().min(1),
  })
  .strict();
export type UsageAdjustmentRequest = z.infer<typeof usageAdjustmentRequestSchema>;

// ── provider cost ────────────────────────────────────────────────────────

export const providerCostEntryViewSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid().nullable(),
  provider: z.string(),
  costType: z.string(),
  /** Integer micros as a string (bigint does not survive JSON), null when genuinely unavailable (GATE-COST01: never fabricated). */
  amountMicros: z.string().nullable(),
  currency: z.string(),
  /** GATE-COST01/RISK-14 — an estimated cost is labelled as such, never presented as measured. */
  source: z.enum(['provider_api', 'estimated', 'manual']),
  costUnavailableReason: z.string().nullable(),
  recordedAt: z.string().datetime({ offset: true }),
});
export type ProviderCostEntryView = z.infer<typeof providerCostEntryViewSchema>;

export const controlProviderCostsQuerySchema = z.object({
  tenantId: z.string().uuid().optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type ControlProviderCostsQuery = z.infer<typeof controlProviderCostsQuerySchema>;
