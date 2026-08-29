'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Button, translate } from '@vyra/ui';
import { markOnboardingCompletionSeenAction } from '../../../actions/onboarding-actions';

/**
 * §30.4 — the one place in the product that uses `display-2xl` and a
 * full-bleed editorial break (`space-14`). Renders exactly once: marking
 * "seen" happens on mount here (not on the CTA click), so navigating away
 * without clicking still counts — `dashboard/page.tsx` will not render this
 * again on the next visit (`lib/onboarding.ts`'s `hasSeenOnboardingCompletion`).
 */
export function CompletionHero() {
  const router = useRouter();

  useEffect(() => {
    void markOnboardingCompletionSeenAction();
  }, []);

  return (
    <div className="vyra-onboarding-completion-hero" style={{ paddingBlock: 'var(--vyra-space-14)' }}>
      <h1 className="vyra-type-display-2xl">{translate('onboarding.completionHeadline')}</h1>
      <p className="vyra-type-body-lg">{translate('onboarding.completionBody')}</p>
      <Button variant="primary" onClick={() => router.push('/portal/content/new')}>
        {translate('onboarding.completionCta')}
      </Button>
    </div>
  );
}
