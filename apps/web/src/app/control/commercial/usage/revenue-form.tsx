'use client';

import { useActionState } from 'react';
import { Button, TextInput, Banner, translate } from '@vyra/ui';
import { setContractedRevenueAction, type FormActionState } from '../../../actions/control-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

const INITIAL_STATE: FormActionState = { error: null };

/** `PATCH /control/billing-cycles/{id}/revenue` — ADR-0036, P15.17. Manual, optional, never inferred from payment status. */
export function RevenueForm() {
  const [state, formAction, pending] = useActionState(setContractedRevenueAction, INITIAL_STATE);
  const error = errorPresentation(state.error);

  return (
    <form action={formAction}>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}
      <TextInput name="tenantId" label={translate('controlUsage.tenantIdLabel')} required />
      <TextInput name="cycleId" label={translate('controlUsage.cycleIdLabel')} required />
      <TextInput name="amountMicros" label={translate('controlCosts.revenueAmountLabel')} required />
      <TextInput name="currency" label={translate('controlCosts.revenueCurrencyLabel')} required />
      <Button type="submit" loading={pending}>
        {translate('controlCosts.revenueSubmit')}
      </Button>
    </form>
  );
}
