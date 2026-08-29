import { z } from 'zod';

/**
 * `GET /studio/content-items/{id}/generation-attempts?tenantId=` — ADR-0037
 * (P22.03 AC-5). Makes the script version -> generation attempt -> media/
 * result chain traceable: `scriptVersionNumber` (from the new
 * `generation_attempt.script_version_id`) and `mediaAssetId` (the existing
 * `asset_ingestion` link an attempt's own ingested result already carries).
 * A thin read over `ContentService.listGenerationAttempts`, never a new
 * entity.
 */
export const studioGenerationAttemptSummarySchema = z.object({
  id: z.string().uuid(),
  attemptNumber: z.number().int(),
  kind: z.enum(['voice', 'video']),
  status: z.enum(['pending', 'submitted', 'completed', 'failed']),
  startedAt: z.string().datetime({ offset: true }),
  completedAt: z.string().datetime({ offset: true }).nullable(),
  scriptVersionNumber: z.number().int().nullable(),
  mediaAssetId: z.string().uuid().nullable(),
});
export type StudioGenerationAttemptSummary = z.infer<typeof studioGenerationAttemptSummarySchema>;

export const studioGenerationAttemptsQuerySchema = z.object({
  tenantId: z.string().uuid(),
});
export type StudioGenerationAttemptsQuery = z.infer<typeof studioGenerationAttemptsQuerySchema>;

export const studioGenerationAttemptsResponseSchema = z.object({
  data: z.array(studioGenerationAttemptSummarySchema),
});
export type StudioGenerationAttemptsResponse = z.infer<typeof studioGenerationAttemptsResponseSchema>;
