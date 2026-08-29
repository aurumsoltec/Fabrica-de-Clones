# Runbook — Consent revocation propagation failed

- **Alarm**: `observability.md` §4 "Consent revocation propagation failed"
  (any, **critical**)
- **Owner/action**: on-call engineer, escalate to the governance owner
  immediately

## Signal

`identity.propagation_failure.count` (P16.01) > 0 — a consent revocation
(`P5.06`) recorded locally (`consent.revoked_at` set immediately) but the
propagation to a bound Digital Twin/Voice Clone at the provider did not
report succeeded.

## Impact

This is a **governance-critical** condition, hence critical severity: the
identity owner's revocation is legally/contractually in effect from the
moment `revoked_at` is set (`P5.06` AC-1 — "takes effect locally before any
provider round-trip"), but the provider-side asset may still be usable
until propagation actually completes. VYRA's own generation paths already
respect the local revocation (`G-1` consent guard re-checks immediately
before every provider submission), so **no new VYRA-initiated generation
can use the revoked identity** regardless of propagation state — the risk
this alarm protects against is the provider-side asset remaining active
outside VYRA's control.

## Diagnosis

1. Identify the consent/twin/voice-clone id from the propagation record
   (`P5.09`'s audit trail — the attempt itself is audited even on failure).
2. Check the provider's own error response for the propagation attempt:
   authentication failure, rate limit, or a genuine provider-side rejection
   are handled differently.

## Safe remediation

1. If the failure is transient (rate limit, timeout), retry propagation —
   this is safe to repeat: propagation state is tracked distinctly from
   local revocation and a repeated attempt cannot un-revoke anything
   (`EX-P5-04`'s own guarantee — "a provider that reports revoked:false is
   never reported as fully propagated").
2. If the provider's credential is the blocker, follow
   `provider-authentication-failure.md`, then retry propagation.
3. If the provider adapter itself cannot complete the revocation call
   (a genuine vendor-side limitation), escalate to the governance owner —
   this may require the vendor's own manual revocation path outside VYRA.

## Rollback/escalation

- **Always escalate to the governance owner for a critical propagation
  failure**, regardless of whether retry resolves it — this alarm exists
  for legal/consent-integrity reasons and the resolution must be recorded
  in the governance audit trail, not only closed operationally.

## Verification

- The consent's propagation status reports fully succeeded.
- The audit record (`P5.09`) shows the successful propagation, distinct
  from the original failed attempt (both are retained — audit is
  append-only, `FF-11`).
