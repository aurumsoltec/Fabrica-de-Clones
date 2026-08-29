'use client';

import { useState } from 'react';
import { Overlay, StatusChip, Timestamp, Skeleton, translate, useShellBreakpoint, type SignedMediaSource } from '@vyra/ui';
import { MediaPlayer } from '@vyra/ui/player';
import { AiDisclosureBadge } from '../../../components/ai-disclosure-badge';
import { requestSignedMediaUrl } from '../../actions/content-actions';
import { errorPresentation } from '../../../lib/error-presentation';
import { ARCHIVED } from '../../../lib/content-item-states';
import type { LibraryTileData } from '../../../lib/library-items';

function formatDuration(seconds: number | null): string | null {
  if (seconds === null) return null;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * §31.10 `MediaTile` — poster (always the `bg-sunken` fallback: no poster
 * URL exists anywhere in the current contract, AC-5), duration, channel
 * mark, AI disclosure (AC-4, non-suppressible), status. AC-7 — archived
 * assets dim but remain playable.
 */
export function MediaTile({ tile }: { tile: LibraryTileData }) {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<SignedMediaSource | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const breakpoint = useShellBreakpoint();
  const archived = tile.state === ARCHIVED;
  const duration = formatDuration(tile.durationSeconds);

  const openPlayer = () => {
    setOpen(true);
    if (!source) {
      requestSignedMediaUrl(tile.id)
        .then(setSource)
        .catch(() => setLoadError('not_found'));
    }
  };

  const presentation = errorPresentation(loadError);
  const mobile = breakpoint === 'xs' || breakpoint === 'sm';

  return (
    <div className="vyra-media-tile" data-state={tile.state} data-archived={archived || undefined}>
      <button type="button" className="vyra-media-tile-trigger" onClick={openPlayer} aria-haspopup="dialog">
        {/* AC-5 — no poster URL exists in the current contract; the sunken frame with the title is the honest state, never a spinner over black. */}
        <div className="vyra-media-tile-poster" data-frame="sunken">
          <span className="vyra-type-body-sm">{translate('library.posterFallback')}</span>
        </div>
        <div className="vyra-media-tile-meta">
          <StatusChip vocabulary="contentItem" state={tile.state} />
          {tile.channel && <span className="vyra-type-mono-sm">{tile.channel}</span>}
          {duration && <span className="vyra-type-mono-sm">{duration}</span>}
          <Timestamp value={tile.updatedAt} />
          <AiDisclosureBadge />
          {archived && <span className="vyra-type-label-sm vyra-archived-chip">{translate('library.archivedChip')}</span>}
        </div>
      </button>

      <Overlay kind={mobile ? 'bottom-sheet' : 'dialog'} open={open} onClose={() => setOpen(false)} title={translate('library.view')}>
        {presentation && <p className="vyra-type-body-sm">{presentation.message}</p>}
        {!source && !presentation && <Skeleton loading><div className="vyra-media-tile-poster" /></Skeleton>}
        {source && <MediaPlayer source={source} title={translate('library.view')} onRequestRefresh={() => requestSignedMediaUrl(tile.id)} />}
      </Overlay>
    </div>
  );
}
