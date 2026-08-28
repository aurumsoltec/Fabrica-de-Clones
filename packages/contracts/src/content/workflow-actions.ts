import { z } from 'zod';

/**
 * Request bodies for the resource sub-actions of `api-contracts.md` §3.2 —
 * each maps to exactly one state-machine transition (T05/T06/T15/T16). The
 * approve actions (T05/T15) take no body — the `Idempotency-Key` header is
 * the only input, per `api-contracts.md` §3.2's shown routes.
 */

export const rejectRequestSchema = z.object({
  reason: z.string().min(1),
});
export type RejectRequest = z.infer<typeof rejectRequestSchema>;
