import type { StringKey } from '@vyra/ui';

/**
 * `SOCIAL_PLATFORMS` (`packages/contracts/src/social/connections.ts`),
 * duplicated as string literals — the same reason `lib/session.ts`'s `Role`
 * duplicates `packages/contracts`' role union (ADR-0003: `apps/web` carries
 * no `@vyra/contracts` import). No `server-only` marker here (unlike
 * `lib/onboarding.ts`, which these constants used to live in): both server
 * screens (`channel-connector.tsx`) and client forms (`P21.04`'s composer)
 * need the platform list and label mapping.
 */
export const SOCIAL_PLATFORMS = ['instagram', 'facebook', 'tiktok'] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export const PLATFORM_LABEL_KEY: Readonly<Record<SocialPlatform, StringKey>> = {
  instagram: 'channel.platformInstagram',
  facebook: 'channel.platformFacebook',
  tiktok: 'channel.platformTiktok',
};
