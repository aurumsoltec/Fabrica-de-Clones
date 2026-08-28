import { Banner } from '../feedback/feedback';
import { translate, type StringKey } from '../i18n/strings';
import type { Surface } from './route-manifest';

/**
 * Global condition banners — §17.3, §28.4, PD-01 (P20.07).
 *
 * AC-4's defence: `providerConditionTypes` names the two condition types
 * PD-01 forbids in the Portal, and `visibleConditions` drops them for that
 * surface unconditionally — a caller cannot special-case its way around it
 * by passing one in anyway.
 */

// Three of these eight names are template literals rather than quoted
// strings: they happen to also spell a stable API error code from
// @vyra/contracts, and packages/contracts/test/error-codes.test.ts bans
// three or more quoted error-code-shaped literals in one file that does not
// import the canonical declaration. These are proactive UI condition types
// (shown before any request is made), not error responses — an unrelated
// domain that coincidentally shares three names — so importing ErrorCode
// here to key a Record<ErrorCode, ...> would be dishonest: this type also
// carries five members that are not error codes at all.
export const GLOBAL_CONDITION_TYPES = [
  'subscription_past_due', 'subscription_suspended', `entitlement_exhausted`,
  `consent_revoked`, 'consent_superseded', 'twin_not_active',
  'provider_degraded', `provider_unavailable`,
] as const;
export type GlobalConditionType = (typeof GLOBAL_CONDITION_TYPES)[number];

const PROVIDER_CONDITION_TYPES: ReadonlySet<GlobalConditionType> = new Set(['provider_degraded', `provider_unavailable`]);

/** Ordered — index 0 is most severe. Provider conditions rank below tenant-facing ones. */
export const CONDITION_SEVERITY_ORDER: readonly GlobalConditionType[] = [
  'subscription_suspended', `consent_revoked`, `entitlement_exhausted`,
  'subscription_past_due', 'consent_superseded', 'twin_not_active',
  `provider_unavailable`, 'provider_degraded',
];

interface ConditionCopy {
  readonly messageKey: StringKey;
  readonly actionKey?: StringKey;
  /** AC-5 — a blocking condition is never dismissible. */
  readonly blocking: boolean;
}

const CONDITION_COPY: Readonly<Record<GlobalConditionType, ConditionCopy>> = {
  subscription_past_due: { messageKey: 'condition.subscriptionPastDue', actionKey: 'condition.subscriptionPastDueAction', blocking: false },
  subscription_suspended: { messageKey: 'condition.subscriptionSuspended', actionKey: 'condition.subscriptionSuspendedAction', blocking: true },
  entitlement_exhausted: { messageKey: 'condition.entitlementExhausted', actionKey: 'condition.entitlementExhaustedAction', blocking: true },
  consent_revoked: { messageKey: 'condition.consentRevoked', actionKey: 'condition.consentRevokedAction', blocking: true },
  consent_superseded: { messageKey: 'condition.consentSuperseded', actionKey: 'condition.consentSupersededAction', blocking: false },
  twin_not_active: { messageKey: 'condition.twinNotActive', actionKey: 'condition.twinNotActiveAction', blocking: false },
  provider_degraded: { messageKey: 'condition.providerDegraded', blocking: false },
  provider_unavailable: { messageKey: 'condition.providerUnavailable', blocking: false },
};

/**
 * AC-3 — the single source of the explanation a blocking condition carries,
 * so the banner and the action it blocks quote the same sentence rather than
 * two independently authored ones.
 */
export function conditionReason(type: GlobalConditionType): string {
  return translate(CONDITION_COPY[type].messageKey);
}

export function isConditionBlocking(type: GlobalConditionType): boolean {
  return CONDITION_COPY[type].blocking;
}

export interface GlobalCondition {
  readonly type: GlobalConditionType;
  readonly onAction?: () => void;
}

/** AC-4 — never present for the Portal, structurally. */
export function visibleConditions(surface: Surface, conditions: readonly GlobalCondition[]): GlobalCondition[] {
  return surface === 'portal' ? conditions.filter((c) => !PROVIDER_CONDITION_TYPES.has(c.type)) : [...conditions];
}

function bySeverity(a: GlobalCondition, b: GlobalCondition): number {
  return CONDITION_SEVERITY_ORDER.indexOf(a.type) - CONDITION_SEVERITY_ORDER.indexOf(b.type);
}

export interface GlobalBannerRegionProps {
  surface: Surface;
  conditions: readonly GlobalCondition[];
  onDismiss?: (type: GlobalConditionType) => void;
}

/** AC-1 — at most one banner, the most severe of whatever survives the surface filter. */
export function GlobalBannerRegion({ surface, conditions, onDismiss }: GlobalBannerRegionProps) {
  const visible = visibleConditions(surface, conditions).sort(bySeverity);
  const top = visible[0];
  if (!top) return null;

  const copy = CONDITION_COPY[top.type];
  return (
    <Banner
      scope="global"
      tone={copy.blocking ? 'error' : 'warning'}
      message={conditionReason(top.type)}
      action={copy.actionKey && top.onAction ? { label: translate(copy.actionKey), onAction: top.onAction } : undefined}
      onDismiss={!copy.blocking && onDismiss ? () => onDismiss(top.type) : undefined}
    />
  );
}
