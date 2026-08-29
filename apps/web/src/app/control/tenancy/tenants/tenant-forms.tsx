'use client';

import { useState } from 'react';
import { Banner, TextInput, translate } from '@vyra/ui';
import { createTenantAction, updateTenantStatusAction } from '../../../actions/control-actions';
import { errorPresentation } from '../../../../lib/error-presentation';
import { ControlDangerousAction } from '../../../../components/control-dangerous-action';

/**
 * `POST /control/tenants` — SUPER_ADMIN only server-side (`api-contracts.md`
 * §5); this form renders for every Control viewer, an ADMIN's submit is
 * denied by the real guard, not hidden here (C-14). P23.03 AC-2 — creation
 * is destructive-guarded (type the slug to confirm) and MFA-gated, same as
 * suspend/reactivate below.
 */
export function CreateTenantForm({ actorLabel }: { actorLabel: string }) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const presentation = errorPresentation(error);

  const submit = async () => {
    const formData = new FormData();
    formData.set('name', name);
    formData.set('slug', slug);
    const result = await createTenantAction({ error: null }, formData);
    if (result.error) {
      setError(result.error);
    } else {
      setError(null);
      setDone(true);
      setName('');
      setSlug('');
    }
  };

  return (
    <div>
      {presentation && <Banner scope="page" tone="error" message={`${presentation.message} ${presentation.nextAction}`} />}
      {done && <Banner scope="page" tone="success" message={translate('controlTenants.createSuccess')} />}
      <TextInput name="name" label={translate('controlTenants.nameLabel')} value={name} onChange={(e) => setName(e.target.value)} required />
      <TextInput name="slug" label={translate('controlTenants.slugLabel')} value={slug} onChange={(e) => setSlug(e.target.value)} required />
      {name && slug ? (
        <ControlDangerousAction
          objectName={slug}
          consequence={translate('controlTenants.createConsequence', undefined, { name })}
          confirmLabel={translate('controlTenants.create')}
          onConfirm={submit}
        />
      ) : (
        <p className="vyra-type-body-sm">{translate('controlTenants.createHint')}</p>
      )}
      <p className="vyra-type-body-sm" data-actor-hint="true">{actorLabel}</p>
    </div>
  );
}

export interface TenantStatusControlProps {
  tenantId: string;
  currentStatus: string;
  affectedInFlightNote: string;
  onDone: () => void;
}

/**
 * P23.03 AC-2/AC-3 — `PATCH /control/tenants/{id}/status` (ADMIN, audited).
 * Suspension states its downstream T22 effect **before** confirmation via
 * `consequence` (`DestructiveConfirm` places this directly above the
 * control, P18.09 §13.5) — never after.
 */
export function TenantStatusControl({ tenantId, currentStatus, affectedInFlightNote, onDone }: TenantStatusControlProps) {
  const [error, setError] = useState<string | null>(null);
  const presentation = errorPresentation(error);
  const target = currentStatus === 'suspended' ? 'active' : 'suspended';

  const submit = async () => {
    const formData = new FormData();
    formData.set('tenantId', tenantId);
    formData.set('status', target);
    const result = await updateTenantStatusAction({ error: null }, formData);
    if (result.error) setError(result.error);
    else {
      setError(null);
      onDone();
    }
  };

  return (
    <div>
      {presentation && <Banner scope="page" tone="error" message={`${presentation.message} ${presentation.nextAction}`} />}
      <ControlDangerousAction
        objectName={tenantId}
        consequence={
          target === 'suspended'
            ? `${translate('controlTenants.suspendConsequence')} ${affectedInFlightNote}`
            : translate('controlTenants.reactivateConsequence')
        }
        confirmLabel={target === 'suspended' ? translate('controlTenants.suspend') : translate('controlTenants.reactivate')}
        onConfirm={submit}
      />
    </div>
  );
}
