'use client';

import { useRouter } from 'next/navigation';
import { Banner, translate } from '@vyra/ui';

/** AC-5 — the danger banner's action is a real navigation, not a no-op. */
export function ProblemsBanner({ count }: { count: number }) {
  const router = useRouter();
  return (
    <Banner
      scope="region"
      tone="error"
      message={translate('dashboard.problemsBannerMessage', undefined, { count })}
      action={{ label: translate('dashboard.problemsBannerAction'), onAction: () => router.push('/portal/content?problems=1') }}
    />
  );
}
