import { Card, Banner, translate } from '@vyra/ui';

/** P15.22/FF-17 — mirrors `STUDIO_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = {
  access: 'authenticated',
  roles: ['OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER', 'ADMIN', 'SUPER_ADMIN'],
};

/**
 * P15.12 — degraded but real routing/authorization. No route in
 * `api-contracts.md` exposes a retrieval trace at all (no "trace" or
 * "retrieval" term appears in the document) — `packages/database`'s
 * `retrieval_trace` table and `findRetrievalTraceById`/`recordRetrievalTrace`
 * exist, but no HTTP surface was ever contracted over them. Genuine contract
 * silence, not an implementation gap P15 is authorized to close.
 */
export default function StudioKnowledgeTracePage() {
  return (
    <Card variant="panel" title={translate('studioKnowledgeTrace.title')}>
      <Banner scope="page" tone="warning" message={translate('studioKnowledgeTrace.unavailable')} />
    </Card>
  );
}
