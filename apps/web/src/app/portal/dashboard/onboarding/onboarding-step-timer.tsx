'use client';

import { useEffect, useState } from 'react';
import { Banner, LiveStateChip, translate } from '@vyra/ui';

/**
 * P21.02 AC-2/AC-4 — a VYRA-owned step's elapsed time and the "we're on it"
 * overdue state. `lib/onboarding.ts`'s own doc comment explains why this is
 * client-side: the real API returns no provisioning-started timestamp, so
 * this tracks "first observed by this browser" in `localStorage` — an
 * honest per-viewer proxy, not a source of truth. It never claims to be the
 * true server-side elapsed time; the copy says "acompanhando há" (tracking
 * for), not "iniciado há" (started).
 */

const STORAGE_PREFIX = 'vyra_onboarding_first_seen:';

function firstSeenAt(stepId: string): number {
  if (typeof window === 'undefined') return Date.now();
  const key = `${STORAGE_PREFIX}${stepId}`;
  try {
    const stored = window.localStorage.getItem(key);
    if (stored) return Number(stored);
    const now = Date.now();
    window.localStorage.setItem(key, String(now));
    return now;
  } catch {
    // Private browsing / storage disabled — fall back to "seen now" for
    // this render; the step simply always shows a fresh elapsed count.
    return Date.now();
  }
}

export function OnboardingStepTimer({
  stepId,
  expectedSeconds,
  label,
  contactHref,
}: {
  stepId: string;
  expectedSeconds: number;
  label: string;
  contactHref: string;
}) {
  const [since] = useState(() => firstSeenAt(stepId));
  const [elapsedSeconds, setElapsedSeconds] = useState(() => Math.max(0, Math.floor((Date.now() - since) / 1000)));

  useEffect(() => {
    const interval = setInterval(() => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - since) / 1000)));
    }, 1000);
    return () => clearInterval(interval);
  }, [since]);

  const overdue = elapsedSeconds > expectedSeconds;

  return (
    <div className="vyra-onboarding-step-timer">
      <LiveStateChip label={label} elapsedSeconds={elapsedSeconds} />
      {overdue && (
        <Banner
          scope="region"
          tone="warning"
          message={translate('onboarding.overdueMessage')}
          action={{ label: translate('onboarding.contactVyra'), onAction: () => window.open(contactHref, '_blank') }}
        />
      )}
    </div>
  );
}
