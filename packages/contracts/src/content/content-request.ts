import { z } from 'zod';

/**
 * `ContentRequest` contracts — `domain-model.md` §6, `prd.md` §8.1 (P8.01).
 *
 * ASM-CR01 / FR-CR03: only `objective` and `channel` are mandatory. Every
 * other FR-CR02 candidate field is optional by design — over-requiring
 * fields is explicitly rejected by the brief, not merely undecided.
 */

export const createContentRequestSchema = z.object({
  objective: z.string().min(1),
  channel: z.string().min(1),
  subject: z.string().min(1).optional(),
  campaignId: z.string().uuid().optional(),
  references: z.array(z.string().min(1)).optional(),
  guidance: z.string().min(1).optional(),
  format: z.string().min(1).optional(),
  priority: z.string().min(1).optional(),
  desiredDate: z.string().date().optional(),
});
export type CreateContentRequest = z.infer<typeof createContentRequestSchema>;

/** `GET`/creation response shape — `api-contracts.md` §3.1. */
export const contentRequestSchema = z.object({
  id: z.string().uuid(),
  objective: z.string(),
  channel: z.string(),
  subject: z.string().nullable(),
  campaignId: z.string().uuid().nullable(),
  references: z.array(z.string()),
  guidance: z.string().nullable(),
  format: z.string().nullable(),
  priority: z.string().nullable(),
  desiredDate: z.string().date().nullable(),
  requestedBy: z.string().uuid(),
  createdAt: z.string().datetime({ offset: true }),
});
export type ContentRequestView = z.infer<typeof contentRequestSchema>;
