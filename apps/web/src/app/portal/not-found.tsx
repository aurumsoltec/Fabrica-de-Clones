import Link from 'next/link';
import { ErrorState, translate } from '@vyra/ui';

/**
 * §31.17 `portal-not-found`. Next.js renders this in place of the
 * segment's own content whenever `notFound()` is called anywhere under
 * `/portal` (e.g. `content/[id]/page.tsx`'s cross-tenant/nonexistent-id
 * case) — it nests inside `portal/layout.tsx`, so the rail and topbar stay,
 * per §31.17's own "inside the shell" rule. Before this file existed,
 * every `notFound()` call in the Portal fell through to Next's own generic
 * default 404 — a real gap this story's coverage check exists to catch.
 *
 * `not_found` and the cross-tenant case render identically here by
 * construction: this is the one page both paths reach (EX-P15-09,
 * `api-contracts.md` §2).
 */
export default function PortalNotFound() {
  return (
    <div className="vyra-page-error">
      <ErrorState scope="page" code="not_found" />
      <Link href="/portal/dashboard" className="vyra-button vyra-button-primary">
        {translate('pageError.backToOverview')}
      </Link>
    </div>
  );
}
