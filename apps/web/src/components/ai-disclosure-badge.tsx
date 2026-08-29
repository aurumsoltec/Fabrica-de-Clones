import { translate } from '@vyra/ui';

/**
 * §31.10/§24.4 key component `AiDisclosureBadge` — FF-15: disclosure appears
 * on every card representing an AI-generated asset, not only the player.
 * There is no prop or tenant setting that removes it (it takes no props at
 * all) — the same non-suppressibility `MediaPlayer`'s own internal
 * `AiDisclosure` gets by construction, mirrored here for the tile since that
 * component is not exported for reuse outside the player itself.
 */
export function AiDisclosureBadge() {
  return (
    <span className="vyra-media-disclosure vyra-type-label-sm" data-disclosure="ai" role="status">
      {translate('media.aiDisclosure')}
    </span>
  );
}
