'use client';

import { useRouter } from 'next/navigation';
import { Banner, BLOCKED_REASON_TABLE, type BlockedReason } from '@vyra/ui';

/**
 * §21.3 — every `BLOCKED` reason renders its message and next action.
 * `ingestion_failed` is the deliberate exception: `BLOCKED_REASON_TABLE`'s
 * `nextAction: null` for it (and the absence of an entry in `hrefByReason`
 * below) is what guarantees no retry/re-render control ever reaches this
 * screen for that reason (`ADR-0034`, `FF-32`, EX-P21-21).
 */
const REASON_HREF: Partial<Record<BlockedReason, string>> = {
  consent_revoked: '/portal/account/consent',
  subscription_suspended: '/portal/account/plan',
  entitlement_exhausted: '/portal/account/plan',
};

export function BlockedReasonBanner({ reason }: { reason: BlockedReason }) {
  const router = useRouter();
  const entry = BLOCKED_REASON_TABLE[reason];
  const href = REASON_HREF[reason];

  return (
    <Banner
      scope="region"
      tone="error"
      message={entry.message}
      action={href && entry.nextAction ? { label: entry.nextAction, onAction: () => router.push(href) } : undefined}
    />
  );
}
