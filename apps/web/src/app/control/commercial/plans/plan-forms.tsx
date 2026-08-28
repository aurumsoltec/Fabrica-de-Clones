'use client';

import { useActionState, useState } from 'react';
import {
  Banner, Button, ImpactPreviewPanel, Select, TextInput, computeImpactPreview, translate,
} from '@vyra/ui';
import {
  createSubscriptionAction, fetchTenantUsageAction, updatePaymentStatusAction, type FormActionState,
} from '../../../actions/control-actions';
import { errorPresentation } from '../../../../lib/error-presentation';
import { ControlDangerousAction } from '../../../../components/control-dangerous-action';

const INITIAL_STATE: FormActionState = { error: null };
const PAYMENT_STATUS_OPTIONS = ['pending', 'paid', 'overdue', 'suspended'].map((s) => ({ value: s, label: s }));

export interface PlanOption {
  id: string;
  code: string;
  name: string;
}

/**
 * `POST /control/subscriptions` — ADMIN (`api-contracts.md` §5). P23.05
 * AC-2/AC-3 — a `customMinutesPerCycle` narrower than the tenant's current
 * consumption runs the change-impact preview (real `GET /control/usage`
 * read) and requires explicit acknowledgement before the MFA-gated,
 * destructive-guarded submit is even offered. `createSubscription` itself
 * writes no `audit_record` today (a real, disclosed backend gap — P23 owns
 * the experience, not the write path, NG1) so "audited" here means the
 * MFA re-assertion's own audit trail (`login_succeeded` via the challenge),
 * not a dedicated entitlement-change record.
 */
export function CreateSubscriptionForm({ plans, actorLabel }: { plans: readonly PlanOption[]; actorLabel: string }) {
  const [tenantId, setTenantId] = useState('');
  const [planId, setPlanId] = useState(plans[0]?.id ?? '');
  const [customMinutes, setCustomMinutes] = useState('');
  const [checking, setChecking] = useState(false);
  const [consumedSeconds, setConsumedSeconds] = useState<number | null | 'unchecked'>('unchecked');
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const presentation = errorPresentation(error);

  const proposedEntitlementSeconds = customMinutes.trim() !== '' ? Number(customMinutes) * 60 : null;
  const impactResult =
    consumedSeconds !== 'unchecked' && consumedSeconds !== null && proposedEntitlementSeconds !== null
      ? computeImpactPreview([{ tenantId, tenantName: tenantId, consumedSeconds }], proposedEntitlementSeconds)
      : null;
  const needsAcknowledgement = (impactResult?.affectedCount ?? 0) > 0;
  const canSubmit = !customMinutes || !needsAcknowledgement || acknowledged;

  const checkImpact = async () => {
    if (!tenantId) return;
    setChecking(true);
    const usage = await fetchTenantUsageAction(tenantId);
    setConsumedSeconds(usage?.consumedSeconds ?? null);
    setChecking(false);
  };

  const submit = async () => {
    const formData = new FormData();
    formData.set('tenantId', tenantId);
    formData.set('planId', planId);
    if (customMinutes.trim() !== '') formData.set('customMinutesPerCycle', customMinutes);
    const result = await createSubscriptionAction(INITIAL_STATE, formData);
    if (result.error) setError(result.error);
    else {
      setError(null);
      setDone(true);
    }
  };

  return (
    <div>
      {presentation && <Banner scope="page" tone="error" message={`${presentation.message} ${presentation.nextAction}`} />}
      {done && <Banner scope="page" tone="success" message={translate('controlPlans.createSubscription')} />}
      <TextInput label={translate('controlPlans.tenantIdLabel')} value={tenantId} onChange={(e) => setTenantId(e.target.value)} required />
      <Select
        label={translate('controlPlans.planIdLabel')}
        options={plans.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))}
        value={planId}
        onChange={(e) => setPlanId(e.target.value)}
      />
      <TextInput
        label={translate('controlPlans.customMinutesLabel')}
        type="number"
        value={customMinutes}
        onChange={(e) => { setCustomMinutes(e.target.value); setConsumedSeconds('unchecked'); setAcknowledged(false); }}
      />
      {customMinutes.trim() !== '' && (
        <div>
          <p className="vyra-type-body-sm">{translate('controlPlans.impactHint')}</p>
          <Button type="button" variant="secondary" onClick={checkImpact} disabled={!tenantId} loading={checking}>
            {translate('controlPlans.impactTitle')}
          </Button>
          {impactResult && (
            <ImpactPreviewPanel result={impactResult} acknowledged={acknowledged} onAcknowledgedChange={setAcknowledged} />
          )}
          <p className="vyra-type-body-sm">{translate('controlPlans.impactUnavailableNote')}</p>
        </div>
      )}
      {canSubmit ? (
        <ControlDangerousAction
          objectName={tenantId}
          consequence={translate('controlPlans.createSubscriptionConsequence')}
          confirmLabel={translate('controlPlans.createSubscription')}
          onConfirm={submit}
        />
      ) : (
        <p className="vyra-type-body-sm">{translate('controlPlans.impactAcknowledgeRequired')}</p>
      )}
      <p className="vyra-type-body-sm" data-actor-hint="true">{actorLabel}</p>
    </div>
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
