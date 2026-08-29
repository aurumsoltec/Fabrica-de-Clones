import { z } from 'zod';

/**
 * P22.06 AC-3 (ADR-0037) — a tenant-configured, generic QA checklist item.
 * No catalog is fixed anywhere in the product: `label` is whatever the
 * tenant configures, and a tenant with none configured returns an empty
 * list (the checklist-and-verdict pane states this rather than inventing
 * criteria).
 */
export const studioQaChecklistItemSchema = z.object({
  id: z.string().uuid(),
  label: z.string(),
});
export type StudioQaChecklistItem = z.infer<typeof studioQaChecklistItemSchema>;

export const studioQaChecklistQuerySchema = z.object({
  tenantId: z.string().uuid(),
});
export type StudioQaChecklistQuery = z.infer<typeof studioQaChecklistQuerySchema>;

export const studioQaChecklistResponseSchema = z.object({
  data: z.array(studioQaChecklistItemSchema),
});
export type StudioQaChecklistResponse = z.infer<typeof studioQaChecklistResponseSchema>;
