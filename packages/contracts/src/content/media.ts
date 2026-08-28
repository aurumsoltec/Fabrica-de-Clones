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
