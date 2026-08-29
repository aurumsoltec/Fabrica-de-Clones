'use client';

import { Button, Timestamp, translate } from '@vyra/ui';
import type { ReadyItemRow } from '../../../lib/calendar-data';

/** §27.5 — `READY` items with no schedule, sorted by age; collapses to a counted chip at `md`. */
export function UnscheduledRail({
  items,
  collapsed,
  onToggleCollapsed,
  onSchedule,
}: {
  items: readonly ReadyItemRow[];
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onSchedule: (itemId: string) => void;
}) {
  const sorted = [...items].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));

  if (collapsed) {
    return (
      <button type="button" className="vyra-unscheduled-rail-chip" onClick={onToggleCollapsed}>
        {translate('calendar.unscheduledChip', undefined, { count: sorted.length })}
      </button>
    );
  }

  return (
    <aside className="vyra-unscheduled-rail" aria-label={translate('calendar.unscheduledRailLabel')}>
      <h2 className="vyra-type-heading-sm">{translate('calendar.unscheduledRailLabel')}</h2>
      {sorted.length === 0 ? (
        <p className="vyra-type-body-sm">{translate('calendar.unscheduledEmpty')}</p>
      ) : (
        <ul>
          {sorted.map((item) => (
            <li key={item.id}>
              <Timestamp value={item.updatedAt} />
              <Button variant="secondary" onClick={() => onSchedule(item.id)}>
                {translate('calendar.scheduleAction')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
