'use client';

import { useState } from 'react';
import { Banner, Button, Overlay, translate } from '@vyra/ui';
import type { StudioDlqMessage, StudioQueueName } from '@vyra/contracts';
import { studioDlqMessagesAction } from '../../../actions/studio-actions';

/**
 * P22.05 AC-5 — DLQ message detail (`GET /studio/queues/{queue}/dlq`,
 * ADR-0037). Renders only the sanctioned operational fields the backend
 * already redacted down to: attempts, age, error class, correlation id.
 * `bodyRedacted: true` is shown explicitly rather than silently omitted —
 * never a secret, raw credential, token value or unneeded customer payload.
 */
export function DlqDetail({ queue }: { queue: StudioQueueName }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<StudioDlqMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unavailableReason, setUnavailableReason] = useState<string | null>(null);

  async function openDrawer() {
    setOpen(true);
    const result = await studioDlqMessagesAction(queue);
    if (result.error || !result.data) { setError(result.error); return; }
    if (!result.data.available) { setUnavailableReason(result.data.reason); return; }
    setMessages(result.data.data);
  }

  return (
    <>
      <Button variant="secondary" onClick={() => void openDrawer()}>
        {translate('studioQueue.dlqViewMessages')}
      </Button>
      {open && (
        <Overlay kind="drawer" open onClose={() => setOpen(false)} title={translate('studioQueue.dlqDrawerTitle', undefined, { queue })} size="md">
          {error && <Banner scope="region" tone="error" message={error} />}
          {unavailableReason && <Banner scope="region" tone="neutral" message={unavailableReason} />}
          {!error && !unavailableReason && messages === null && (
            <p className="vyra-type-body-sm">{translate('studioQueue.dlqLoading')}</p>
          )}
          {messages !== null && (
            messages.length === 0 ? (
              <p className="vyra-type-body-md">{translate('studioQueue.dlqEmpty')}</p>
            ) : (
              <ul className="vyra-dlq-message-list">
                {messages.map((message, index) => (
                  <li key={index} className="vyra-dlq-message-row">
                    <span className="vyra-type-body-sm">
                      {translate('studioQueue.dlqAttempts', undefined, { count: message.receiveCount })}
                    </span>
                    {message.ageMs !== null && (
                      <span className="vyra-type-body-sm">
                        {translate('studioQueue.dlqAge', undefined, { seconds: Math.round(message.ageMs / 1000) })}
                      </span>
                    )}
                    {message.errorClass && (
                      <span className="vyra-type-mono-sm">
                        {translate('studioQueue.dlqErrorClass', undefined, { errorClass: message.errorClass })}
                      </span>
                    )}
                    {message.correlationId && (
                      <span className="vyra-type-mono-sm">
                        {translate('studioQueue.dlqCorrelation', undefined, { correlationId: message.correlationId })}
                      </span>
                    )}
                    <span className="vyra-type-body-sm vyra-tone-neutral">{translate('studioQueue.dlqBodyRedacted')}</span>
                  </li>
                ))}
              </ul>
            )
          )}
        </Overlay>
      )}
    </>
  );
}
