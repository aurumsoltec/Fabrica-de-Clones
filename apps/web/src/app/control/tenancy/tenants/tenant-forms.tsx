'use client';

import { useActionState } from 'react';
import { Button, TextInput, Select, Banner, translate } from '@vyra/ui';
import {
  createTenantAction,
  updateTenantStatusAction,
  type FormActionState,
} from '../../../actions/control-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

const INITIAL_STATE: FormActionState = { error: null };

const STATUS_OPTIONS = ['active', 'suspended', 'closed'].map((s) => ({ value: s, label: s }));

/** `POST /control/tenants` — SUPER_ADMIN only server-side (`api-contracts.md` §5); this form renders for every Control viewer, ADMIN's submit is denied by the real guard, not hidden here (C-14). */
export function CreateTenantForm() {
  const [state, formAction, pending] = useActionState(createTenantAction, INITIAL_STATE);
  const error = errorPresentation(state.error);

  return (
    <form action={formAction}>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}
      <TextInput name="name" label={translate('controlTenants.nameLabel')} required />
      <TextInput name="slug" label={translate('controlTenants.slugLabel')} required />
      <Button type="submit" loading={pending}>
        {translate('controlTenants.create')}
      </Button>
    </form>
  );
}

/** `PATCH /control/tenants/{id}/status` — ADMIN, audited. */
export function TenantStatusForm() {
  const [state, formAction, pending] = useActionState(updateTenantStatusAction, INITIAL_STATE);
  const error = errorPresentation(state.error);

  return (
    <form action={formAction}>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}
      <TextInput name="tenantId" label={translate('controlTenants.tenantIdLabel')} required />
      <Select name="status" label={translate('controlTenants.statusLabel')} options={STATUS_OPTIONS} required />
      <Button type="submit" loading={pending}>
        {translate('controlTenants.updateStatus')}
      </Button>
    </form>
  );
}
