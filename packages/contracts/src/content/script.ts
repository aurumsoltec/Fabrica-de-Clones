import { z } from 'zod';

/**
 * `GET /content-items/{id}/script` — ADR-0036 (P15.06 dependency closure).
 * The item's current script: text, version, provenance (context snapshot +
 * retrieval trace + prompt version + resolved model ref, when P10 recorded
 * one) and revision history. `provenance` is `null` only for a script
 * predating `context_snapshot` linkage — never omitted silently.
 */
export const scriptProvenanceSchema = z.object({
  contextSnapshotId: z.string().uuid(),
  retrievalTraceId: z.string().uuid().nullable(),
  promptVersionId: z.string().uuid().nullable(),
  resolvedModelRef: z.string().nullable(),
});
export type ScriptProvenance = z.infer<typeof scriptProvenanceSchema>;

export const scriptStatusSchema = z.enum(['current', 'superseded', 'rejected']);

export const scriptRevisionSummarySchema = z.object({
  id: z.string().uuid(),
  versionNumber: z.number().int(),
  status: scriptStatusSchema,
  wordCount: z.number().int(),
  estimatedDurationSeconds: z.number().int(),
  createdAt: z.string().datetime({ offset: true }),
});
export type ScriptRevisionSummary = z.infer<typeof scriptRevisionSummarySchema>;

export const scriptDetailSchema = z.object({
  id: z.string().uuid(),
  contentItemId: z.string().uuid(),
  versionNumber: z.number().int(),
  body: z.string(),
  wordCount: z.number().int(),
  estimatedDurationSeconds: z.number().int(),
  status: scriptStatusSchema,
  createdAt: z.string().datetime({ offset: true }),
  provenance: scriptProvenanceSchema.nullable(),
  revisions: z.array(scriptRevisionSummarySchema),
  /** P15.06 AC-3 — the tenant's own script acceptance-step configuration (P8.09). */
  tenantScriptApprovalMode: z.enum(['MANUAL', 'AUTO']),
});
export type ScriptDetailView = z.infer<typeof scriptDetailSchema>;
