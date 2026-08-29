import 'server-only';
import { apiCall } from './api';
import { READY, SCHEDULED, PUBLISHING, PUBLISHED, ARCHIVED } from './content-item-states';

/**
 * P21.06 §31.10 — "browse and retrieve *approved and published* assets"
 * (FR-P07). No dedicated library-list endpoint exists (P15.09's own
 * comment) — derived here from `GET /content-items`, restricted to the
 * states reachable only after approval (`READY` onward): `VIDEO_REVIEW`
 * already carries a `mediaAssetId` too, but that item is pending approval,
 * not yet library material.
 *
 * Channel and duration are not on `ContentItem` at all (`channel` lives on
 * `ContentRequest`, duration on the media asset record) — each tile fetches
 * both in parallel, bounded to the current page's items only (never the
 * whole history at once), a real N+1 this contract's shape forces without a
 * batch/join endpoint (NG1: no new API resource this epic could add one
 * with).
 */
const LIBRARY_STATES: readonly string[] = [READY, SCHEDULED, PUBLISHING, PUBLISHED, ARCHIVED];
const PAGE_LIMIT = 24;

export interface LibraryTileData {
  readonly id: string;
  readonly state: string;
  readonly mediaAssetId: string;
  readonly updatedAt: string;
  readonly channel: string | null;
  readonly durationSeconds: number | null;
}

interface ContentItemRow {
  id: string;
  state: string;
  requestId: string;
  mediaAssetId: string | null;
  updatedAt: string;
}
interface MediaAssetView {
  durationSeconds: number | null;
}
interface ContentRequestView {
  channel: string;
}

export async function fetchLibraryPage(
  cookieHeader: string,
  cursor: string | null,
): Promise<{ tiles: LibraryTileData[]; nextCursor: string | null }> {
  const query = new URLSearchParams({ limit: String(PAGE_LIMIT) });
  if (cursor) query.set('cursor', cursor);
  const listResult = await apiCall<{ data: ContentItemRow[]; nextCursor: string | null }>(
    'GET',
    `/content-items?${query.toString()}`,
    { cookieHeader },
  );

  const eligible = listResult.body.data.filter(
    (row): row is ContentItemRow & { mediaAssetId: string } => row.mediaAssetId !== null && LIBRARY_STATES.includes(row.state),
  );

  const tiles = await Promise.all(
    eligible.map(async (row): Promise<LibraryTileData> => {
      const [mediaResult, requestResult] = await Promise.allSettled([
        apiCall<MediaAssetView>('GET', `/media-assets/${row.mediaAssetId}`, { cookieHeader }),
        apiCall<ContentRequestView>('GET', `/content-requests/${row.requestId}`, { cookieHeader }),
      ]);
      return {
        id: row.id,
        state: row.state,
        mediaAssetId: row.mediaAssetId,
        updatedAt: row.updatedAt,
        durationSeconds: mediaResult.status === 'fulfilled' ? mediaResult.value.body.durationSeconds : null,
        channel: requestResult.status === 'fulfilled' ? requestResult.value.body.channel : null,
      };
    }),
  );

  return { tiles, nextCursor: listResult.body.nextCursor };
}
