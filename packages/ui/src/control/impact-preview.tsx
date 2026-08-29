'use client';

import { useState } from 'react';
import { Checkbox } from '../primitives/controls';
import { translate } from '../i18n/strings';

/**
 * `control-plans` — P23.05 (§33.4, FR-C03).
 *
 * "Reducing an entitlement below a tenant's current consumption exhausts it
 * immediately" (context) — `computeImpactPreview` is the pure rule
 * (independently tested); `ImpactPreviewPanel` is the UI that requires
 * explicit, count-naming acknowledgement before a change proceeds
 * (AC-2, EX-P23-06).
 */

export interface TenantConsumption {
  readonly tenantId: string;
  readonly tenantName: string;
  readonly consumedSeconds: number;
}

export interface ImpactPreviewResult {
  readonly affected: readonly TenantConsumption[];
  readonly affectedCount: number;
}

/** A tenant is affected when its current consumption would already exceed the proposed entitlement. */
export function computeImpactPreview(
  consumptions: readonly TenantConsumption[],
  proposedEntitlementSeconds: number,
): ImpactPreviewResult {
  const affected = consumptions.filter((c) => c.consumedSeconds > proposedEntitlementSeconds);
  return { affected, affectedCount: affected.length };
}

export interface ImpactPreviewPanelProps {
  result: ImpactPreviewResult;
  onAcknowledgedChange: (acknowledged: boolean) => void;
  acknowledged: boolean;
}

export function ImpactPreviewPanel({ result, onAcknowledgedChange, acknowledged }: ImpactPreviewPanelProps) {
  if (result.affectedCount === 0) {
    return <p className="vyra-type-body-sm" data-impact="none">{translate('controlPlans.impactNone')}</p>;
  }
  return (
    <div className="vyra-impact-preview" data-impact="affected">
      <p className="vyra-type-body-md" data-impact-count={result.affectedCount}>
        {translate('controlPlans.impactAffectedCount', undefined, { count: result.affectedCount })}
      </p>
      <ul>
        {result.affected.map((t) => (
          <li key={t.tenantId} className="vyra-type-body-sm">{t.tenantName}</li>
        ))}
      </ul>
      <Checkbox
        label={translate('controlPlans.impactAcknowledge', undefined, { count: result.affectedCount })}
        checked={acknowledged}
        onChange={(e) => onAcknowledgedChange(e.target.checked)}
      />
    </div>
  );
}

/** AC-4 — the extension point is stated as a recorded architectural decision (ADR-0029), never "coming soon" nor a disabled button. */
export function PaymentExtensionNotice() {
  return (
    <div className="vyra-payment-extension-notice" data-deliberate="true">
      <p className="vyra-type-body-md">{translate('controlPlans.paymentExtensionTitle')}</p>
      <p className="vyra-type-body-sm">{translate('controlPlans.paymentExtensionBody')}</p>
    </div>
  );
}

/** Small state helper for the acknowledgement checkbox above — see the file header for why "all assigned tenants" is not enumerable today. */
export function useAcknowledgement() {
  const [acknowledged, setAcknowledged] = useState(false);
  return { acknowledged, setAcknowledged } as const;
}
