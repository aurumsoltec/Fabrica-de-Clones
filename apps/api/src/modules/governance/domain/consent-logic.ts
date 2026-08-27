/**
 * Pure consent-activity logic (P5.01 AC-5, I-GV1). No I/O — the state a
 * consent is in is a function of its own fields and the current instant,
 * never of a separately-maintained flag.
 */

export interface ConsentActivityFields {
  revokedAt: Date | null;
  validFrom: Date;
  validUntil: Date | null;
}

export type ConsentInactiveReason = 'not_yet_valid' | 'expired' | 'revoked';

/**
 * `null` = active. An expired validity window makes consent inactive
 * without an explicit revocation event (P5.01 AC-5, EX-P5-01a).
 */
export function consentInactiveReason(consent: ConsentActivityFields, now: Date): ConsentInactiveReason | null {
  if (consent.revokedAt !== null) return 'revoked';
  if (consent.validFrom > now) return 'not_yet_valid';
  if (consent.validUntil !== null && consent.validUntil <= now) return 'expired';
  return null;
}

export const isConsentActive = (consent: ConsentActivityFields, now: Date): boolean =>
  consentInactiveReason(consent, now) === null;

export interface ConsentScopeFields {
  scope: { allowedUses: string[] };
  prohibitedUses: string[];
}

/**
 * I-GV1 — "an active, unexpired Consent covers the requested scope." Active
 * alone is not sufficient (FF-30 AC-4 tests this): a requested use must be
 * explicitly allowed and never explicitly prohibited, even within an
 * otherwise-active consent (prohibited uses are always checked, regardless
 * of what `allowedUses` also lists — an explicit prohibition wins).
 */
export const consentCoversScope = (consent: ConsentScopeFields, requestedUse: string): boolean =>
  !consent.prohibitedUses.includes(requestedUse) && consent.scope.allowedUses.includes(requestedUse);
