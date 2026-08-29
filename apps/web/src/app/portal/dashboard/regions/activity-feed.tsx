import { cookies } from 'next/headers';
import Link from 'next/link';
import { Card, EmptyState, Skeleton, StatusChip, Timestamp, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';

/** §31.3 row 4, 4-col — the most recently changed items. Own streaming boundary (AC-3). */

interface ContentItemRow {
  id: string;
  state: string;
  updatedAt: string;
}

export async function ActivityFeed() {
  const jar = await cookies();
  const cookieHeader = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let rows: ContentItemRow[] = [];
  let loadError: string | null = null;
  try {
    const result = await apiCall<{ data: ContentItemRow[] }>('GET', '/content-items?limit=8', { cookieHeader });
    rows = result.body.data;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  if (loadError) {
    const presentation = errorPresentation(loadError);
    return (
      <Card variant="panel" title={translate('dashboard.activityTitle')}>
        <p className="vyra-type-body-md">{presentation?.message}</p>
        <p className="vyra-type-body-sm">{presentation?.nextAction}</p>
      </Card>
    );
  }

  if (rows.length === 0) {
    return (
      <Card variant="panel" title={translate('dashboard.activityTitle')}>
        <EmptyState kind="absent-by-design" title={translate('dashboard.activityEmptyTitle')} body={translate('dashboard.activityEmpty')} />
      </Card>
    );
  }

  return (
    <Card variant="panel" title={translate('dashboard.activityTitle')}>
      <ul className="vyra-dashboard-activity-list">
        {rows.map((row) => (
          <li key={row.id}>
            <Link href={`/portal/content/${row.id}`} className="vyra-dashboard-activity-row">
              <StatusChip vocabulary="contentItem" state={row.state} />
              <Timestamp value={row.updatedAt} />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function ActivityFeedSkeleton() {
  return (
    <Skeleton loading>
      <div data-skeleton-region="activity-feed">
        <Card variant="panel" title={translate('dashboard.activityTitle')}>
          <div className="vyra-skeleton-row" />
          <div className="vyra-skeleton-row" />
        </Card>
      </div>
    </Skeleton>
  );
}
