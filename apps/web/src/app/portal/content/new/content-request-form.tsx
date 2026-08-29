'use client';

import { useActionState, useState } from 'react';
import { Button, TextInput, TextArea, Select, Banner, EmptyState, translate, BLOCKED_REASON_TABLE } from '@vyra/ui';
import { submitContentRequestAction, type FormActionState } from '../../../actions/content-actions';
import { errorPresentation } from '../../../../lib/error-presentation';
import { BlockedReasonBanner } from '../../../../components/blocked-reason-banner';
import { ConnectChannelButton } from '../../../../components/connect-channel-button';
import { SOCIAL_PLATFORMS, PLATFORM_LABEL_KEY } from '../../../../lib/social-platforms';
import type { GenerationGuardReason } from '../../../../lib/generation-guard';

/**
 * P15.05/P21.04 — only `objective` and `channel` are required
 * (`api-contracts.md` §3.1, AC-1); every other field offered is exactly the
 * optional set §3.1 names, no more (AC-1). `idempotencyKey` is generated
 * once when this component mounts, not per submit attempt, so a double-click
 * resubmission carries the same value (AC-5) — the API's own idempotency-key
 * table resolves that to the already-created object without ever surfacing
 * `idempotency_key_reuse` to a same-payload retry
 * (`packages/database/src/idempotency.ts`); that stable code is reserved for
 * a genuine same-key-different-payload conflict, which still renders as a
 * form-level error here.
 *
 * AC-2 — marking polarity inverts (§13.1): because the majority of fields
 * are optional, the two required fields carry a visible `Required` tag next
 * to their control, composed here rather than added to `@vyra/ui`'s `Field`
 * (NG5 — no new primitive; every other Portal form keeps the default
 * "Optional" polarity `Field` already renders via its own asterisk).
 *
 * AC-3 — the channel selector lists connected channels only; a disconnected
 * platform renders with the same `ConnectChannelButton` `P21.02`'s
 * onboarding checklist uses, so the client learns *why* an option is
 * missing instead of it being silently absent.
 *
 * AC-4/EX-P21-06 — `blockedReason` (from `getGenerationGuardState`, read
 * server-side by `page.tsx`) disables `Submit request` before the client
 * ever attempts it.
 */
const INITIAL_STATE: FormActionState = { error: null };

function RequiredTag() {
  return (
    <span className="vyra-type-label-sm vyra-required-tag" aria-hidden="true">
      {translate('common.required')}
    </span>
  );
}

export function ContentRequestForm({
  blockedReason,
  connectedChannels,
}: {
  blockedReason: GenerationGuardReason | null;
  connectedChannels: readonly string[];
}) {
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [state, formAction, pending] = useActionState(submitContentRequestAction, INITIAL_STATE);
  const error = errorPresentation(state.error);
  const disabled = blockedReason !== null;
  const disconnectedChannels = SOCIAL_PLATFORMS.filter((p) => !connectedChannels.includes(p));

  const channelOptions = connectedChannels.map((platform) => ({
    value: platform,
    label: translate(PLATFORM_LABEL_KEY[platform as (typeof SOCIAL_PLATFORMS)[number]] ?? 'channel.platformUnknown'),
  }));

  return (
    <form action={formAction} aria-disabled={disabled}>
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      {blockedReason && <BlockedReasonBanner reason={blockedReason} />}
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}

      {/* AC-1/AC-2 — the required block, unmissable and tagged. */}
      <div className="vyra-content-request-required">
        <div className="vyra-field-with-tag">
          <TextArea name="objective" label={translate('contentRequest.objectiveLabel')} required disabled={disabled} />
          <RequiredTag />
        </div>

        <div className="vyra-field-with-tag">
          {channelOptions.length > 0 ? (
            <Select
              name="channel"
              label={translate('contentRequest.channelLabel')}
              required
              disabled={disabled}
              options={channelOptions}
            />
          ) : (
            // AC-3/§19.1 — a real `first-run` empty state inside the channel
            // field itself, rather than a select with nothing selectable or
            // a bare "no data" line.
            <EmptyState
              kind="first-run"
              title={translate('contentRequest.noChannelConnectedTitle')}
              body={translate('contentRequest.noChannelConnected')}
              primaryAction={
                disconnectedChannels[0] ? (
                  <ConnectChannelButton
                    platform={disconnectedChannels[0]}
                    label={translate('channel.connectAction', undefined, { platform: translate(PLATFORM_LABEL_KEY[disconnectedChannels[0]]) })}
                  />
                ) : null
              }
            />
          )}
          <RequiredTag />
        </div>

        {disconnectedChannels.length > 0 && (
          <div className="vyra-content-request-channel-connect">
            <p className="vyra-type-body-sm">{translate('contentRequest.connectMoreChannels')}</p>
            {disconnectedChannels.map((platform) => (
              <ConnectChannelButton
                key={platform}
                platform={platform}
                label={translate('channel.connectAction', undefined, { platform: translate(PLATFORM_LABEL_KEY[platform]) })}
              />
            ))}
          </div>
        )}
      </div>

      {/* AC-1 — everything else, progressively disclosed. Native <details> —
          keyboard-operable (Space/Enter) with no new primitive (NG5). */}
      <details className="vyra-content-request-optional">
        <summary className="vyra-type-label-md">{translate('contentRequest.addDetails')}</summary>
        <TextInput name="subject" label={translate('contentRequest.subjectLabel')} disabled={disabled} />
        <TextInput name="campaignId" label={translate('contentRequest.campaignLabel')} disabled={disabled} />
        <TextArea name="references" label={translate('contentRequest.referencesLabel')} hint={translate('contentRequest.referencesHint')} disabled={disabled} />
        <TextArea name="guidance" label={translate('contentRequest.guidanceLabel')} disabled={disabled} />
        <TextInput name="format" label={translate('contentRequest.formatLabel')} disabled={disabled} />
        <TextInput name="priority" label={translate('contentRequest.priorityLabel')} disabled={disabled} />
        <TextInput name="desiredDate" type="date" label={translate('contentRequest.desiredDateLabel')} disabled={disabled} />
      </details>

      <Button
        type="submit"
        loading={pending}
        disabled={disabled}
        disabledReason={blockedReason ? BLOCKED_REASON_TABLE[blockedReason].message : undefined}
      >
        {translate('contentRequest.submit')}
      </Button>
    </form>
  );
}
