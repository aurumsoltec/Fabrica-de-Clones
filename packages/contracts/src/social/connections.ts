import { z } from 'zod';

/**
 * Social connection OAuth flow — `api-contracts.md` §3.7, `social-publishing.md`
 * §2.2, P13.02.
 *
 * Never a plaintext token in sight: the ciphertext lives only in
 * `social_connection` (FF-10) and is never rendered into a view.
 */

export const SOCIAL_PLATFORMS = ['instagram', 'facebook', 'tiktok'] as const;
export const socialPlatformSchema = z.enum(SOCIAL_PLATFORMS);
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export const SOCIAL_CONNECTION_STATUSES = [
  'connect',
  'active',
  'expiring',
  'refreshed',
  'revoked',
  'invalid',
] as const;
export const socialConnectionStatusSchema = z.enum(SOCIAL_CONNECTION_STATUSES);
export type SocialConnectionStatus = (typeof SOCIAL_CONNECTION_STATUSES)[number];

/** `POST /social-connections/{platform}/start` response — the caller redirects the browser here. */
export const startOAuthResponseSchema = z.object({
  authorizationUrl: z.string().url(),
  state: z.string().min(1),
});
export type StartOAuthResponse = z.infer<typeof startOAuthResponseSchema>;

/**
 * `GET /social-connections/callback` — `state` is verified bound to the
 * session that started the flow (P13.02 AC-1); a mismatched or forged
 * `state` is rejected before `code` is ever exchanged.
 */
export const oauthCallbackQuerySchema = z.object({
  platform: socialPlatformSchema,
  state: z.string().min(1),
  code: z.string().min(1),
});
export type OAuthCallbackQuery = z.infer<typeof oauthCallbackQuerySchema>;

/** `GET /social-connections` — "health with the failing prerequisite named" (P13.04 AC-4). */
export const socialConnectionViewSchema = z.object({
  id: z.string().uuid(),
  platform: socialPlatformSchema,
  externalAccountRef: z.string(),
  scopes: z.array(z.string()),
  status: socialConnectionStatusSchema,
  tokenExpiresAt: z.string().datetime({ offset: true }).nullable(),
  healthCheckFailedReason: z.string().nullable(),
  connectedAt: z.string().datetime({ offset: true }),
});
export type SocialConnectionView = z.infer<typeof socialConnectionViewSchema>;

export const socialConnectionListResponseSchema = z.object({
  data: z.array(socialConnectionViewSchema),
});
export type SocialConnectionListResponse = z.infer<typeof socialConnectionListResponseSchema>;

/** `GET /studio/social-connections?tenantId=` — ADR-0037 (P22.07). Same read as `GET /social-connections`, explicit `tenantId`. */
export const studioSocialConnectionsQuerySchema = z.object({
  tenantId: z.string().uuid(),
});
export type StudioSocialConnectionsQuery = z.infer<typeof studioSocialConnectionsQuerySchema>;
