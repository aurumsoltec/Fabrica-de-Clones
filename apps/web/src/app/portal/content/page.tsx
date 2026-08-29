import Link from 'next/link';
import { cookies } from 'next/headers';
import { Select, TextInput, translate, CONTENT_ITEM_STATES } from '@vyra/ui';
import { apiCall, ApiError } from '../../../lib/api';
import { errorPresentation } from '../../../lib/error-presentation';
import { ContentItemsGrid, type ContentItemRow } from './content-items-grid';
import { RequestedItemToast } from './requested-item-toast';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };


/**
 * P15.08 — content tracking. AC-1: state/campaignId/channel filters, cursor
 * pagination (never offset). State options are `CONTENT_ITEM_STATES`
 * (`packages/ui`'s status-table, P18.13) — never a screen-local literal
 * list, per the string-source lint (AC-3, `status.dom.test.tsx`).
 */

interface ListResponse {
  data: ContentItemRow[];
  nextCursor: string | null;
}

export default async function ContentTrackingPage({
  searchParams,
}: {
  searchParams: Promise<{ state?: string; campaignId?: string; channel?: string; cursor?: string; requested?: string }>;
}) {
  const params = await searchParams;
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  const query = new URLSearchParams();
  if (params.state) query.set('state', params.state);
  if (params.campaignId) query.set('campaignId', params.campaignId);
  if (params.channel) query.set('channel', params.channel);
  if (params.cursor) query.set('cursor', params.cursor);

  let listResult: ListResponse | null = null;
  let loadError: string | null = null;
  try {
    const result = await apiCall<ListResponse>('GET', `/content-items?${query.toString()}`, { cookieHeader: cookieHdr });
    listResult = result.body;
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

  const rows = listResult?.data ?? [];

  return (
    <div>
      {params.requested && <RequestedItemToast itemId={params.requested} />}
      <Link href="/portal/content/new" className="vyra-button vyra-button-primary">
        {translate('contentRequest.newCta')}
      </Link>

      <form method="get" className="vyra-content-filter-form">
        <Select
          name="state"
          label={translate('contentTracking.filterState')}
          defaultValue={params.state ?? ''}
          options={[{ value: '', label: translate('contentTracking.filterAll') }, ...CONTENT_ITEM_STATES.map((s) => ({ value: s, label: s }))]}
        />
        <input type="hidden" name="campaignId" value={params.campaignId ?? ''} />
        <TextInput name="channel" label={translate('contentTracking.filterChannel')} defaultValue={params.channel ?? ''} />
        <button type="submit" className="vyra-button vyra-button-secondary">
          {translate('contentTracking.applyFilter')}
        </button>
      </form>

      <ContentItemsGrid rows={rows} status={rows.length === 0 ? 'empty' : 'ready'} />

      {listResult?.nextCursor && (
        <Link
          href={`/portal/content?${new URLSearchParams({
            ...(params.state ? { state: params.state } : {}),
            ...(params.channel ? { channel: params.channel } : {}),
            cursor: listResult.nextCursor,
          }).toString()}`}
        >
          {translate('table.loadMore')}
        </Link>
      )}
    </div>
  );
}
