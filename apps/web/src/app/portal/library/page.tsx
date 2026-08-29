import Link from 'next/link';
import { cookies } from 'next/headers';
import { EmptyState, translate } from '@vyra/ui';
import { ApiError } from '../../../lib/api';
import { errorPresentation } from '../../../lib/error-presentation';
import { fetchLibraryPage } from '../../../lib/library-items';
import { MediaTile } from './media-tile';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };

/**
 * §31.10 `portal-library` — responsive media grid (AC-1: 4/3/2/1 columns via
 * `data-columns` on `.vyra-media-grid`, the CSS/token layer's job to render,
 * same convention as every other grid in this codebase). Search/date/type
 * filters named in §31.10's regions are not implemented: none of
 * `search`/`date`/`type` are allowlisted `GET /content-items` params
 * (`api-contracts.md` §3.2) and this epic adds no new API surface (NG1) —
 * a client-only filter over one loaded page would misrepresent itself as
 * filtering the whole library. Cursor "load more" is real.
 */
export default async function LibraryPage({ searchParams }: { searchParams: Promise<{ cursor?: string }> }) {
  const params = await searchParams;
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let tiles: Awaited<ReturnType<typeof fetchLibraryPage>>['tiles'] = [];
  let nextCursor: string | null = null;
  let loadError: string | null = null;
  try {
    const result = await fetchLibraryPage(cookieHdr, params.cursor ?? null);
    tiles = result.tiles;
    nextCursor = result.nextCursor;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  if (loadError) {
    const presentation = errorPresentation(loadError);
    return (
      <div>
        <p className="vyra-type-body-md">{presentation?.message}</p>
        <p className="vyra-type-body-sm">{presentation?.nextAction}</p>
      </div>
    );
  }

  if (tiles.length === 0 && !params.cursor) {
    return (
      <EmptyState
        kind="first-run"
        title={translate('library.firstRunTitle')}
        body={translate('library.firstRunBody')}
        primaryAction={
          <a href="/portal/content/new" className="vyra-button vyra-button-primary">
            {translate('contentRequest.newCta')}
          </a>
        }
      />
    );
  }

  return (
    <div>
      <h2 className="vyra-type-heading-lg">{translate('library.title')}</h2>
      <div className="vyra-media-grid" data-columns="4-3-2-1">
        {tiles.map((tile) => (
          <MediaTile key={tile.id} tile={tile} />
        ))}
      </div>
      {nextCursor && (
        <Link href={`/portal/library?cursor=${encodeURIComponent(nextCursor)}`} className="vyra-button vyra-button-secondary">
          {translate('table.loadMore')}
        </Link>
      )}
    </div>
  );
}
