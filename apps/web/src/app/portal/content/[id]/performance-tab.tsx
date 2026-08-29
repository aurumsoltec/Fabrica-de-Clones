import { Card, EmptyState, translate } from '@vyra/ui';
import { apiCall } from '../../../../lib/api';

interface PerformanceEntry {
  platform: string;
  capturedAt: string;
  views: number | null;
  engagement: number | null;
}

/**
 * §31.6 Performance tab — `GET /performance?contentItemId=` (`FF-16`, zero
 * provider calls), the same snapshot-only route `P21.08`'s dashboard reads.
 * Collection only begins once the item has published, so anything earlier
 * is `absent-by-design`, never an error.
 */
export async function PerformanceTab({ itemId, published, cookieHeader }: { itemId: string; published: boolean; cookieHeader: string }) {
  if (!published) {
    return (
      <EmptyState
        kind="absent-by-design"
        title={translate('performance.notPublishedTitle')}
        body={translate('performance.notPublishedBody')}
      />
    );
  }

  let entries: PerformanceEntry[] = [];
  try {
    const result = await apiCall<{ data: PerformanceEntry[] }>('GET', `/performance?contentItemId=${itemId}`, { cookieHeader });
    entries = result.body.data;
  } catch {
    entries = [];
  }

  if (entries.length === 0) {
    return (
      <EmptyState
        kind="absent-by-design"
        title={translate('performance.collectionPendingTitle')}
        body={translate('performance.collectionPendingBody')}
      />
    );
  }

  return (
    <Card variant="panel" title={translate('performance.title')}>
      <ul className="vyra-item-performance-list">
        {entries.map((entry, i) => (
          <li key={i} className="vyra-type-body-sm">
            {entry.platform} — {entry.views ?? 0} · {entry.engagement ?? 0}
          </li>
        ))}
      </ul>
    </Card>
  );
}
