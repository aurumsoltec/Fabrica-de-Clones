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
  /** ADR-0037 (P22.03) — added to the same existing `script` read so the version rail can diff without a new route. */
  body: z.string(),
  /** ADR-0037 (P22.03 AC-1) — non-null only when `status === 'rejected'`. */
  rejectionReason: z.string().nullable(),
});
export type ScriptRevisionSummary = z.infer<typeof scriptRevisionSummarySchema>;

/** `GET /studio/content-items/{id}/script?tenantId=` — ADR-0036 (P15.15). Same read as the Portal route, explicit tenantId. */
export const studioScriptQuerySchema = z.object({
  tenantId: z.string().uuid(),
});
export type StudioScriptQuery = z.infer<typeof studioScriptQuerySchema>;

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
  /** ASM-P22-02/OQ-PX-02 (P22.02 AC-3) — `config.SCRIPT_WORDS_PER_MINUTE`, so the live runtime estimate is never a client-side literal. */
  wordsPerMinute: z.number().int().positive(),
  /** T07 (P22.03 AC-4) — `config.MAX_SCRIPT_REVISIONS`, so `Revisions n / m` is never a client-side literal. */
  maxScriptRevisions: z.number().int().positive(),
  /** ADR-0037 (P22.02 AC-6) — the single-writer lock; both null when unlocked. */
  scriptLockedBy: z.string().uuid().nullable(),
  scriptLockedAt: z.string().datetime({ offset: true }).nullable(),
});
export type ScriptDetailView = z.infer<typeof scriptDetailSchema>;

/** `POST /studio/content-items/{id}/script/lock` and `.../take-over` and `.../release` — ADR-0037 (P22.02 AC-6). */
export const scriptLockRequestSchema = z
  .object({
    tenantId: z.string().uuid(),
  })
  .strict();
export type ScriptLockRequest = z.infer<typeof scriptLockRequestSchema>;

export const scriptLockStateSchema = z.object({
  lockedBy: z.string().uuid().nullable(),
  lockedAt: z.string().datetime({ offset: true }).nullable(),
});
export type ScriptLockState = z.infer<typeof scriptLockStateSchema>;

/**
 * `PATCH /studio/content-items/{id}/script` — ADR-0037 (P22.02). Edits the
 * *current* script version's `body` in place; `word_count`/
 * `estimated_duration_seconds` are always recomputed server-side from the
 * new `body` — never accepted from the caller (AC-3's live runtime estimate
 * would otherwise be trivially spoofable). Not a state transition: FF-06's
 * target (`content_item.state`) is untouched.
 */
export const studioUpdateScriptRequestSchema = z
  .object({
    tenantId: z.string().uuid(),
    body: z.string().min(1),
  })
  .strict();
export type StudioUpdateScriptRequest = z.infer<typeof studioUpdateScriptRequestSchema>;
