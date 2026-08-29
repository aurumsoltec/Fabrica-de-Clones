'use client';

import { useRouter } from 'next/navigation';
import { Banner, BLOCKED_REASON_TABLE, type BlockedReason } from '@vyra/ui';

/**
 * §21.3 — renders a `BLOCKED` reason's message and next action. Shared by
 * the item detail screen (P21.05 AC-4, a real `BLOCKED` item) and every
 * pre-empted generation guard (P21.04 AC-4, P21.09 AC-4, P21.10 AC-4 —
 * `lib/generation-guard.ts`'s `GenerationGuardReason` is a subset of the
 * same closed set, reusing the one canonical table rather than a second
 * copy of its copy). `ingestion_failed` is the deliberate exception:
 * `BLOCKED_REASON_TABLE`'s `nextAction: null` for it (and the absence of an
 * entry in `REASON_HREF` below) is what guarantees no retry/re-render
 * control ever renders for that reason (`ADR-0034`, `FF-32`, EX-P21-21).
 * `twin_revoked`/`voice_revoked` are the other reasons with no href: the
 * table's own next action for them is "Contact VYRA", which the Portal has
 * no screen for — a `/portal/account/twin` link would say one thing and do
 * another.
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
