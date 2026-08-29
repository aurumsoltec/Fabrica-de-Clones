import { z } from 'zod';

/**
 * `api-contracts.md` §3.4 — `GET /media-assets/{id}` (metadata only) and
 * `POST /media-assets/{id}/download-url` (short-lived signed URL). Media
 * bytes are never proxied through the API (`aws-topology.md` §5) — this
 * schema carries no byte content, only the metadata + signed pointer.
 */
export const mediaAssetViewSchema = z.object({
  id: z.string().uuid(),
  kind: z.enum(['audio', 'video', 'thumbnail']),
  bytes: z.number().int().positive(),
  durationSeconds: z.number().int().positive().nullable(),
  createdAt: z.string().datetime({ offset: true }),
});
export type MediaAssetView = z.infer<typeof mediaAssetViewSchema>;

export const downloadUrlResponseSchema = z.object({
  url: z.string().min(1),
  expiresAt: z.string().datetime({ offset: true }),
});
export type DownloadUrlResponse = z.infer<typeof downloadUrlResponseSchema>;

/**
 * `GET /studio/content-items/{id}/media/signed-url?tenantId=` — ADR-0037
 * (P22.06 AC-1). `GET /content-items/{id}/media/signed-url`'s guard already
 * names `QA_REVIEWER`, but derives tenant from `actor.tenantId`, which is
 * always `null` for an internal actor — this is the Studio-side dispatcher
 * with an explicit target, the same class of gap `ADR-0036`'s script read
 * and `ADR-0037`'s schedule dispatcher already closed.
 */
export const studioContentItemMediaQuerySchema = z.object({
  tenantId: z.string().uuid(),
});
export type StudioContentItemMediaQuery = z.infer<typeof studioContentItemMediaQuerySchema>;
