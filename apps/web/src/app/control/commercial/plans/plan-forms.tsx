'use client';

import { useActionState } from 'react';
import { Button, TextInput, Select, Banner, translate } from '@vyra/ui';
import {
  createSubscriptionAction,
  updatePaymentStatusAction,
  type FormActionState,
} from '../../../actions/control-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

const INITIAL_STATE: FormActionState = { error: null };
const PAYMENT_STATUS_OPTIONS = ['pending', 'paid', 'overdue', 'suspended'].map((s) => ({ value: s, label: s }));

/** `POST /control/subscriptions` — ADMIN (`api-contracts.md` §5). */
export function CreateSubscriptionForm() {
  const [state, formAction, pending] = useActionState(createSubscriptionAction, INITIAL_STATE);
  const error = errorPresentation(state.error);

  return (
    <form action={formAction}>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}
      <TextInput name="tenantId" label={translate('controlPlans.tenantIdLabel')} required />
      <TextInput name="planId" label={translate('controlPlans.planIdLabel')} required />
      <Button type="submit" loading={pending}>
        {translate('controlPlans.createSubscription')}
      </Button>
    </form>
  );
}

/** `PATCH /control/subscriptions/{id}/payment` — ADMIN (`api-contracts.md` §5): "body: paymentStatus, externalRef, note". */
export function PaymentStatusForm() {
  const [state, formAction, pending] = useActionState(updatePaymentStatusAction, INITIAL_STATE);
  const error = errorPresentation(state.error);

  return (
    <form action={formAction}>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}
      <TextInput name="subscriptionId" label={translate('controlPlans.subscriptionIdLabel')} required />
      <TextInput name="tenantId" label={translate('controlPlans.tenantIdLabel')} required />
      <Select name="paymentStatus" label={translate('controlPlans.paymentStatusLabel')} options={PAYMENT_STATUS_OPTIONS} required />
      <Button type="submit" loading={pending}>
        {translate('controlPlans.updatePayment')}
      </Button>
    </form>
  );
}
