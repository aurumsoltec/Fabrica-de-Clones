'use client';

import { useActionState, useState } from 'react';
import { Button, TextInput, RadioGroup, Banner, translate } from '@vyra/ui';
import { recordUsageAdjustmentAction, type FormActionState } from '../../../actions/control-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

const INITIAL_STATE: FormActionState = { error: null };

/** `POST /control/usage/adjustments` — ADMIN, "the only write path into the usage ledger outside the workflow engine" (`api-contracts.md` §5). */
export function UsageAdjustmentForm() {
  const [state, formAction, pending] = useActionState(recordUsageAdjustmentAction, INITIAL_STATE);
  const [direction, setDirection] = useState<'credit' | 'debit'>('credit');
  const error = errorPresentation(state.error);

  return (
    <form action={formAction}>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}
      <TextInput name="tenantId" label={translate('controlUsage.tenantIdLabel')} required />
      <TextInput name="cycleId" label={translate('controlUsage.cycleIdLabel')} required />
      <TextInput name="seconds" type="number" label={translate('controlUsage.secondsLabel')} required />
      <RadioGroup
        legend={translate('controlUsage.directionLabel')}
        name="direction"
        value={direction}
        onChange={(v) => setDirection(v as 'credit' | 'debit')}
        options={[
          { value: 'credit', label: translate('controlUsage.directionCredit') },
          { value: 'debit', label: translate('controlUsage.directionDebit') },
        ]}
      />
      <TextInput name="reasonCode" label={translate('controlUsage.reasonLabel')} required />
      <Button type="submit" loading={pending}>
        {translate('controlUsage.submit')}
      </Button>
    </form>
  );
}
