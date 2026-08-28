import { MetaPublishingProvider, TikTokPublishingProvider } from '@vyra/providers';
import type { PublishingProvider } from '@vyra/providers';
import type { SocialPlatform } from '@vyra/database';
import type { SocialConfig } from './config';
import { MockMetaTransport, MockTikTokTransport, type MockTransportOptions } from './mock-transports';

/**
 * Resolves the real `PublishingProvider` adapter for a platform (P13.07,
 * P13.08) — never a bare mock stand-in: the dispatcher exercises the same
 * SELF_ONLY-forcing, creator-eligibility and GATE-TT02 disclosure-block
 * logic the adapter's own unit tests already prove, wired against a
 * deterministic mock transport (`PROVIDER_MODE=mock`, FF-08).
 */
export function resolvePublishingProvider(
  platform: SocialPlatform,
  config: SocialConfig,
  transportOptions: MockTransportOptions = {},
): PublishingProvider {
  if (platform === 'tiktok') {
    return new TikTokPublishingProvider({
      transport: new MockTikTokTransport(transportOptions),
      audited: config.tiktokAudited,
      aigcFieldResolved: config.tiktokAigcFieldResolved,
    });
  }
  // instagram, facebook — both Meta Graph API surfaces (`social-publishing.md` §2).
  return new MetaPublishingProvider(new MockMetaTransport(transportOptions));
}
