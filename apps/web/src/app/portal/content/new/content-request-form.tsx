'use client';

import { useActionState, useState } from 'react';
import { Button, TextInput, TextArea, Banner, translate, BLOCKED_REASON_TABLE } from '@vyra/ui';
import { submitContentRequestAction, type FormActionState } from '../../../actions/content-actions';
import { errorPresentation } from '../../../../lib/error-presentation';
import { BlockedReasonBanner } from '../../../../components/blocked-reason-banner';
import type { GenerationGuardReason } from '../../../../lib/generation-guard';

/**
 * P15.05 — only `objective` and `channel` are required (FR-CR03, AC-1); every
 * other field offered is exactly `api-contracts.md` §3.1's optional set
 * (AC-4), no more. `idempotencyKey` is generated once when this component
 * mounts, not per submit attempt, so a double-click resubmission carries the
 * same value (AC-2).
 *
 * P21.04 AC-4/EX-P21-06 — `blockedReason` (from `getGenerationGuardState`,
 * read server-side by `page.tsx`) disables `Submit request` before the
 * client ever attempts it: a revoked twin, exhausted entitlement or
 * suspended subscription each carry a §21.3 reason and, where a Portal
 * screen exists for it, a link — the same `BlockedReasonBanner` the item
 * detail screen uses for a real `BLOCKED` item, since the reason vocabulary
 * is the same closed set.
 */
const INITIAL_STATE: FormActionState = { error: null };

export function ContentRequestForm({ blockedReason }: { blockedReason: GenerationGuardReason | null }) {
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [state, formAction, pending] = useActionState(submitContentRequestAction, INITIAL_STATE);
  const error = errorPresentation(state.error);
  const disabled = blockedReason !== null;

  return (
    <form action={formAction} aria-disabled={disabled}>
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      {blockedReason && <BlockedReasonBanner reason={blockedReason} />}
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}

      <TextInput name="objective" label={translate('contentRequest.objectiveLabel')} required disabled={disabled} />
      <TextInput name="channel" label={translate('contentRequest.channelLabel')} required disabled={disabled} />
      <TextInput name="subject" label={translate('contentRequest.subjectLabel')} disabled={disabled} />
      <TextInput name="campaignId" label={translate('contentRequest.campaignLabel')} disabled={disabled} />
      <TextArea name="references" label={translate('contentRequest.referencesLabel')} hint={translate('contentRequest.referencesHint')} disabled={disabled} />
      <TextArea name="guidance" label={translate('contentRequest.guidanceLabel')} disabled={disabled} />
      <TextInput name="format" label={translate('contentRequest.formatLabel')} disabled={disabled} />
      <TextInput name="priority" label={translate('contentRequest.priorityLabel')} disabled={disabled} />
      <TextInput name="desiredDate" type="date" label={translate('contentRequest.desiredDateLabel')} disabled={disabled} />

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
