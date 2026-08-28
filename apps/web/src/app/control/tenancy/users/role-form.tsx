'use client';

import { useActionState } from 'react';
import { Button, TextInput, Select, Banner, translate } from '@vyra/ui';
import { changeRoleAction, type FormActionState } from '../../../actions/control-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

const INITIAL_STATE: FormActionState = { error: null };

/** `INTERNAL_ROLES` (`packages/contracts`), duplicated as literals for the same reason `lib/session.ts` does — apps/web cannot import @vyra/contracts. */
const INTERNAL_ROLE_OPTIONS = [
  'SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER',
].map((role) => ({ value: role, label: role }));

/** P15.19 AC-1 — SUPER_ADMIN-only server-side; audited. */
export function RoleForm() {
  const [state, formAction, pending] = useActionState(changeRoleAction, INITIAL_STATE);
  const error = errorPresentation(state.error);

  return (
    <form action={formAction}>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}
      <TextInput name="userId" label={translate('controlUsers.userIdLabel')} required />
      <Select name="internalRole" label={translate('controlUsers.roleLabel')} options={INTERNAL_ROLE_OPTIONS} required />
      <Button type="submit" loading={pending}>
        {translate('controlUsers.changeRole')}
      </Button>
    </form>
  );
}
