import { translate, type StringKey } from '@vyra/ui';
import { ConnectChannelButton } from './connect-channel-button';
import { SOCIAL_PLATFORMS, type OnboardingSocialConnection } from '../../../../lib/onboarding';

/**
 * §31.2 `ChannelConnector` — step 6. Out of scope per this story's own note
 * is connection *mechanics* (OAuth completion, health checks — `P13.02`/
 * `P15.11`'s job); this is the one-shot start action `P21.04` AC-3's channel
 * selector also needs, reused rather than duplicated.
 */
const PLATFORM_LABEL_KEY: Readonly<Record<(typeof SOCIAL_PLATFORMS)[number], StringKey>> = {
  instagram: 'channel.platformInstagram',
  facebook: 'channel.platformFacebook',
  tiktok: 'channel.platformTiktok',
};

export function ChannelConnector({ connections }: { connections: readonly OnboardingSocialConnection[] }) {
  const connectedPlatforms = new Set(connections.filter((c) => c.status !== 'revoked').map((c) => c.platform));

  return (
    <div className="vyra-onboarding-channel-connector">
      {connections.length > 0 && (
        <ul className="vyra-onboarding-channel-list">
          {connections
            .filter((c) => c.status !== 'revoked')
            .map((c) => (
              <li key={c.id} className="vyra-type-body-sm">
                {translate(PLATFORM_LABEL_KEY[c.platform as (typeof SOCIAL_PLATFORMS)[number]] ?? 'channel.platformUnknown')}
                {' — '}
                {translate('channel.statusConnected')}
              </li>
            ))}
        </ul>
      )}
      <div className="vyra-onboarding-channel-picker">
        {SOCIAL_PLATFORMS.filter((p) => !connectedPlatforms.has(p)).map((platform) => (
          <ConnectChannelButton
            key={platform}
            platform={platform}
            label={translate('channel.connectAction', undefined, { platform: translate(PLATFORM_LABEL_KEY[platform]) })}
          />
        ))}
      </div>
    </div>
  );
}
