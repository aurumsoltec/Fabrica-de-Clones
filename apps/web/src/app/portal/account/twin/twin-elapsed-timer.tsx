'use client';

import { useEffect, useState } from 'react';
import { LiveStateChip } from '@vyra/ui';

/**
 * Same honest "first observed by this browser" proxy `P21.02`'s
 * `OnboardingStepTimer` uses — `lib/onboarding.ts`'s own doc comment
 * explains why: no `provisioningStartedAt` exists anywhere in the real
 * `GET /digital-twin/status` response.
 */
export function TwinElapsedTimer({ stepId, label }: { stepId: string; label: string }) {
  const [since] = useState(() => {
    if (typeof window === 'undefined') return Date.now();
    const key = `vyra_onboarding_first_seen:${stepId}`;
    try {
      const stored = window.localStorage.getItem(key);
      if (stored) return Number(stored);
      const now = Date.now();
      window.localStorage.setItem(key, String(now));
      return now;
    } catch {
      return Date.now();
    }
  });
  const [elapsedSeconds, setElapsedSeconds] = useState(() => Math.max(0, Math.floor((Date.now() - since) / 1000)));

  useEffect(() => {
    const interval = setInterval(() => setElapsedSeconds(Math.max(0, Math.floor((Date.now() - since) / 1000))), 1000);
    return () => clearInterval(interval);
  }, [since]);

  return <LiveStateChip label={label} elapsedSeconds={elapsedSeconds} />;
}
