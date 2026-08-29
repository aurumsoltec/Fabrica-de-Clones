'use client';

import { useState } from 'react';
import { Banner, Button, Overlay, translate } from '@vyra/ui';
import type { StudioSourceChunkView } from '@vyra/contracts';
import { studioSourceChunksAction } from '../../../actions/studio-actions';

/**
 * P22.04 AC-4 — a source's own chunk preview and coverage count, over
 * `GET /studio/knowledge-sources/{id}/chunks` (ADR-0037). A `received`/
 * `parsing`/`chunking`/`embedding` source legitimately has zero chunks yet —
 * that is reported as-is (`totalChunks: 0`), never hidden behind a generic
 * "unavailable".
 */
export function SourceChunksDrawer({ tenantId, sourceId, status }: { tenantId: string; sourceId: string; status: string }) {
  const [open, setOpen] = useState(false);
  const [chunks, setChunks] = useState<StudioSourceChunkView[] | null>(null);
  const [totalChunks, setTotalChunks] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function openDrawer() {
    setOpen(true);
    const result = await studioSourceChunksAction(tenantId, sourceId);
    if (result.error || !result.data) { setError(result.error); return; }
    setChunks(result.data.data);
    setTotalChunks(result.data.totalChunks);
  }

  return (
    <>
      <Button variant="secondary" onClick={() => void openDrawer()}>
        {translate('studioKnowledge.previewChunks')}
      </Button>
      {open && (
        <Overlay kind="drawer" open onClose={() => setOpen(false)} title={translate('studioKnowledge.chunksTitle')} size="md">
          {error && <Banner scope="region" tone="error" message={error} />}
          {!error && chunks === null && <p className="vyra-type-body-sm">{translate('studioKnowledge.chunksLoading')}</p>}
          {chunks !== null && (
            <>
              <p className="vyra-type-body-sm">{translate('studioKnowledge.chunksCount', undefined, { count: totalChunks })}</p>
              {chunks.length === 0 ? (
                <p className="vyra-type-body-md">{translate('studioKnowledge.chunksEmpty', undefined, { status })}</p>
              ) : (
                <ul className="vyra-knowledge-chunks-list">
                  {chunks.map((chunk) => (
                    <li key={chunk.id} className="vyra-knowledge-chunk-row">
                      <span className="vyra-type-mono-sm">#{chunk.ordinal}</span>
                      <p className="vyra-type-body-sm">{chunk.text}</p>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Overlay>
      )}
    </>
  );
}
