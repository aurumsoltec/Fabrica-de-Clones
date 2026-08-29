'use client';

import { useState, useTransition } from 'react';
import { Overlay, Button, Select, TextInput, Banner, translate } from '@vyra/ui';
import { scheduleItemAction, rescheduleItemAction } from '../../actions/calendar-actions';
import { errorPresentation } from '../../../lib/error-presentation';
import { PLATFORM_LABEL_KEY } from '../../../lib/social-platforms';
import { CHANNEL_BEST_TIME, isChannelRestricted } from '../../../lib/calendar-config';

export interface ScheduleTarget {
  readonly itemId: string;
  /** Present only when this is a reschedule of an already-`SCHEDULED` item. */
  readonly scheduledPublicationId?: string;
  readonly prefillDate?: string; // YYYY-MM-DD
}

/**
 * §27.4 — "Click an empty cell -> create-request drawer prefilled with that
 * date" and the rail's own per-item `Schedule` action both open this. AC-6 —
 * a TikTok target states `SELF_ONLY` before scheduling, not after.
 */
export function ScheduleDrawer({
  target,
  channels,
  unscheduled,
  onClose,
  onScheduled,
}: {
  target: ScheduleTarget | null;
  channels: readonly { id: string; platform: string }[];
  unscheduled: readonly { id: string }[];
  onClose: () => void;
  onScheduled: () => void;
}) {
  const [selectedItemId, setSelectedItemId] = useState('');
  const [platform, setPlatform] = useState(channels[0]?.platform ?? '');
  const [date, setDate] = useState(target?.prefillDate ?? '');
  const [time, setTime] = useState(CHANNEL_BEST_TIME[channels[0]?.platform ?? ''] ?? '09:00');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!target) return null;

  // "Click an empty cell" carries no item — the drawer picks one from the
  // unscheduled rail's own set (§27.4); a rail/rescheduling entry already
  // carries a real itemId.
  const itemId = target.itemId || selectedItemId;
  const channel = channels.find((c) => c.platform === platform);
  const restricted = isChannelRestricted(platform);
  const presentation = errorPresentation(error);

  const submit = () => {
    if (!channel || !date || !time || !itemId) return;
    const scheduledFor = new Date(`${date}T${time}:00`).toISOString();
    startTransition(async () => {
      const result = target.scheduledPublicationId
        ? await rescheduleItemAction(target.scheduledPublicationId, itemId, channel.id, scheduledFor)
        : await scheduleItemAction(itemId, channel.id, scheduledFor);
      if (result.ok) {
        onScheduled();
        onClose();
      } else {
        setError(result.errorCode ?? 'internal_error');
      }
    });
  };

  return (
    <Overlay kind="dialog" open size="sm" title={translate('calendar.scheduleDrawerTitle')} onClose={onClose}>
      {presentation && <Banner scope="region" tone="error" message={`${presentation.message} ${presentation.nextAction}`} />}
      {!target.itemId && (
        <Select
          label={translate('calendar.itemPickerLabel')}
          value={selectedItemId}
          onChange={(e) => setSelectedItemId(e.target.value)}
          options={[
            { value: '', label: translate('calendar.itemPickerPlaceholder') },
            ...unscheduled.map((u) => ({ value: u.id, label: u.id.slice(0, 8) })),
          ]}
        />
      )}
      <Select
        label={translate('contentRequest.channelLabel')}
        value={platform}
        onChange={(e) => setPlatform(e.target.value)}
        options={channels.map((c) => ({ value: c.platform, label: translate(PLATFORM_LABEL_KEY[c.platform as keyof typeof PLATFORM_LABEL_KEY] ?? 'channel.platformUnknown') }))}
      />
      {restricted && <Banner scope="region" tone="warning" message={translate('calendar.selfOnlyWarning')} />}
      <TextInput type="date" label={translate('calendar.dateLabel')} value={date} onChange={(e) => setDate(e.target.value)} required />
      <TextInput type="time" label={translate('calendar.timeLabel')} value={time} onChange={(e) => setTime(e.target.value)} required />
      <Button onClick={submit} loading={pending} disabled={!channel || !date || !time || !itemId}>
        {translate('calendar.scheduleSubmit')}
      </Button>
    </Overlay>
  );
}
