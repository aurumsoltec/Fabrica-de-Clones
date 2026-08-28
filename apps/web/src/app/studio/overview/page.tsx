import { cookies } from 'next/headers';
import Link from 'next/link';
import { Card, translate } from '@vyra/ui';
import { apiCall } from '../../../lib/api';

/** P15.22/FF-17 — mirrors `STUDIO_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = {
  access: 'authenticated',
  roles: ['OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER', 'ADMIN', 'SUPER_ADMIN'],
};

interface QueueDepth {
  state: string;
  depth: number;
}

/**
 * Studio operations overview — a compact snapshot linking to the real
 * screens (`studio-clients`, `studio-queue`). `GET /studio/queues` is
 * `OPERATIONS_MANAGER`-only server-side; a role this page's own broader
 * guard admits (CONTENT_STRATEGIST/QA_REVIEWER/PUBLISHER oversight) sees
 * the link without the count — the same "shell visible, real API decides
 * real access" pattern `studio-qa`/`studio-knowledge` already use.
 */
export default async function StudioOverviewPage() {
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let totalDepth: number | null = null;
  try {
    const result = await apiCall<{ data: QueueDepth[] }>('GET', '/studio/queues', { cookieHeader: cookieHdr });
    totalDepth = result.body.data.reduce((sum, q) => sum + q.depth, 0);
  } catch {
    // OPERATIONS_MANAGER/ADMIN/SUPER_ADMIN-only — a denied role simply sees no count (below).
  }

  return (
    <div>
      <Card variant="metric" title={translate('studio.overviewTitle')}>
        {totalDepth !== null ? (
          <p className="vyra-type-heading-md">{translate('studioQueue.depthLabel', undefined, { depth: totalDepth })}</p>
        ) : (
          <p className="vyra-type-body-md">{translate('studio.overviewComingSoon')}</p>
        )}
        <Link href="/studio/production/queue" className="vyra-type-body-sm">
          {translate('studioQueue.title')}
        </Link>
      </Card>
      <Card variant="panel" title={translate('studioClients.title')}>
        <Link href="/studio/clients" className="vyra-type-body-sm">
          {translate('studioClients.title')}
        </Link>
      </Card>
    </div>
  );
}
