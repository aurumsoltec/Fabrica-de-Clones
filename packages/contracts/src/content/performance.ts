import { z } from 'zod';

/**
 * `GET /performance?contentItemId=&platform=&window=` — `api-contracts.md`
 * §3.5, P14.06. AC-4 — no `tenantId` here: the read derives tenant from the
 * session, same as `calendar.ts`. Every filter is optional (`api-contracts.
 * md` §1's "explicit allowlisted query params" — an allowlist does not
 * require every entry to be mandatory).
 */
export const performanceQuerySchema = z.object({
  contentItemId: z.string().uuid().optional(),
  platform: z.enum(['instagram', 'facebook', 'tiktok']).optional(),
  window: z.string().min(1).optional(),
});
export type PerformanceQuery = z.infer<typeof performanceQuerySchema>;

/**
 * `GET /studio/performance?tenantId=&...` — ADR-0036 (P15.16). Same shape
 * and same `PerformanceService.list` (snapshot-only, FF-16: zero provider
 * call) as the Portal route above; the only addition is the explicit
 * `tenantId` a Studio operator names, matching `api-contracts.md` §4's
 * convention for every other cross-tenant Studio route.
 */
/**
 * ADR-0037 (P22.10) — `tenantId` optional: present, single-tenant as
 * before; absent, folds cross-tenant per §32.14's Performance-is-cross-
 * tenant-by-default rule. `cursor`/`limit` (P22.10 AC-5, added in this
 * epic's final closure pass) paginate the cross-tenant fold's own tenant
 * list — the same `(created_at, id)` opaque-cursor shape every other list
 * route in this codebase already uses (`cursorPaginationQuerySchema`);
 * ignored when `tenantId` is present, since that path is a single
 * tenant's own snapshot rows, never paginated (P14.06's original AC-1
 * scope, unchanged).
 */
export const studioPerformanceQuerySchema = performanceQuerySchema.extend({
  tenantId: z.string().uuid().optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type StudioPerformanceQuery = z.infer<typeof studioPerformanceQuerySchema>;

/**
 * FR-PF02/FR-PF03, I-PF1 (`performance.md` §1, §2) — every normalized field
 * is nullable and no default coerces absence to zero. `rawPayload` is
 * omitted from the read response deliberately: it is a re-normalization
 * source (I-PF2), not a dashboard field, and platform-native keys are not a
 * contract this route publishes.
 */
export const performanceEntrySchema = z.object({
  id: z.string().uuid(),
  publicationId: z.string().uuid(),
  platform: z.enum(['instagram', 'facebook', 'tiktok']),
  externalContentId: z.string(),
  capturedAt: z.string().datetime({ offset: true }),
  capturedBucket: z.string(),
  views: z.number().int().nonnegative().nullable(),
  reach: z.number().int().nonnegative().nullable(),
  likes: z.number().int().nonnegative().nullable(),
  comments: z.number().int().nonnegative().nullable(),
  shares: z.number().int().nonnegative().nullable(),
  saves: z.number().int().nonnegative().nullable(),
  watchTime: z.number().int().nonnegative().nullable(),
  avgWatchTime: z.number().int().nonnegative().nullable(),
  engagement: z.number().nonnegative().nullable(),
});
export type PerformanceEntry = z.infer<typeof performanceEntrySchema>;

/**
 * AC-3 — results are per-platform; no cross-platform aggregate is computed
 * here (ASM-PF01, `performance.md` §6).
 */
export const performanceResponseSchema = z.object({
  data: z.array(performanceEntrySchema),
});
export type PerformanceResponse = z.infer<typeof performanceResponseSchema>;

/** ADR-0037 (P22.10) — the cross-tenant fold's own entry shape, `tenantId` added since `performance_snapshot` has no client dimension to reuse. */
export const studioPerformanceEntrySchema = performanceEntrySchema.extend({
  tenantId: z.string().uuid(),
});
export type StudioPerformanceEntry = z.infer<typeof studioPerformanceEntrySchema>;

export const studioPerformanceResponseSchema = z.object({
  data: z.array(studioPerformanceEntrySchema),
  /**
   * AC-4's "explicit zeros, never omitted" needs the *page's own tenant
   * set*, independent of `data` — a tenant with zero snapshots in the
   * window contributes no `data` rows at all, so `data` alone cannot say
   * which tenants this page actually covers. `null` when `tenantId` was
   * given (the single-tenant path folds nothing).
   */
  pageTenantIds: z.array(z.string().uuid()).nullable(),
  /** `null` when `tenantId` was given (unpaginated single-tenant read) or the last tenant page was reached. */
  nextCursor: z.string().nullable(),
});
export type StudioPerformanceResponse = z.infer<typeof studioPerformanceResponseSchema>;
