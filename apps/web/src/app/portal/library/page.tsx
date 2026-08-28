import { cookies } from 'next/headers';
import { Card, StatusChip, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../lib/api';
import { errorPresentation } from '../../../lib/error-presentation';
import { LibraryItem } from './library-item';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };


/**
 * P15.09 — no dedicated library-list endpoint exists in `apps/api` (only
 * `GET /content-items` and the per-item signed-URL route); the library is
 * derived here from content items that carry a `mediaAssetId`, reusing the
 * same real endpoints `P15.06`/`P15.07` already bind to. AC-1: only metadata
 * renders from this list; a signed URL is requested per item, on demand,
 * inside `LibraryItem` — never eagerly for the whole page (AC-2/AC-3).
 */
interface ContentItemView {
  id: string;
  state: string;
  mediaAssetId: string | null;
  campaignId: string | null;
  updatedAt: string;
}

export default async function LibraryPage() {
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let items: ContentItemView[] = [];
  let loadError: string | null = null;
  try {
    const result = await apiCall<{ data: ContentItemView[] }>('GET', '/content-items?limit=50', { cookieHeader: cookieHdr });
    items = result.body.data.filter((i) => i.mediaAssetId !== null);
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  if (loadError) {
    const presentation = errorPresentation(loadError);
    return (
      <Card variant="panel" title={translate('library.loadErrorTitle')}>
        <p className="vyra-type-body-md">{presentation?.message}</p>
        <p className="vyra-type-body-sm">{presentation?.nextAction}</p>
      </Card>
    );
  }

  return (
    <Card variant="object" title={translate('library.title')}>
      {items.length === 0 ? (
        <p className="vyra-type-body-md">{translate('library.empty')}</p>
      ) : (
        <ul className="vyra-library-list">
          {items.map((item) => (
            <li key={item.id}>
              <StatusChip vocabulary="contentItem" state={item.state} />
              <LibraryItem itemId={item.id} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
