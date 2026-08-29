'use client';

import { useState, type ReactNode } from 'react';
import { SegmentedControl, translate } from '@vyra/ui';

export interface ItemTab {
  readonly id: string;
  readonly labelKey: Parameters<typeof translate>[0];
  readonly content: ReactNode;
}

/** §31.6 — Overview · Script · Video · Publication · Performance, each panel already resolved server-side. */
export function ItemTabs({ tabs }: { tabs: readonly ItemTab[] }) {
  const [active, setActive] = useState(tabs[0]?.id ?? '');

  return (
    <div className="vyra-item-tabs">
      <SegmentedControl
        label={translate('contentDetail.tabsLabel')}
        options={tabs.map((t) => ({ value: t.id, label: translate(t.labelKey) }))}
        value={active}
        onChange={setActive}
      />
      {tabs.map((tab) => (
        <div key={tab.id} role="tabpanel" hidden={tab.id !== active}>
          {tab.content}
        </div>
      ))}
    </div>
  );
}
