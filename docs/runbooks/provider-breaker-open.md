# Runbook — Provider breaker open

- **Alarm**: `observability.md` §4 "Provider breaker open" (any, **high**)
- **Owner/action**: on-call engineer

## Signal

`provider.breaker.state` (P16.01) with dimension `state=open`, any
occurrence — `packages/providers/src/resilience.ts`'s `CircuitBreaker`
opened after `failureThreshold` consecutive breaker-eligible failures
(`provider-architecture.md` §5).

## Impact

Every call to the affected vendor fails fast with `circuitOpenError`
without reaching the provider at all, until the breaker's `cooldownMs`
elapses and it moves to `half_open` to test recovery. This protects the
vendor from a retry storm and protects VYRA from burning time on a call
that will not succeed — it is a symptom of an underlying failure, not the
failure itself.

## Diagnosis

1. Check for a concurrent "Provider auth error" alarm — an authentication
   failure is the most common breaker-eligible cause; if present, follow
   `provider-authentication-failure.md` first.
2. If no auth error, check `provider.call.error.count` by `errorClass` for
   the same vendor/window to find which failure class actually tripped the
   breaker (`isBreakerEligible` in `packages/contracts`).
3. Check the vendor's own status page for an outage.

## Safe remediation

- Fix the underlying cause (credential, vendor outage resolution).
- **Do not manually force the breaker closed.** It is designed to
  self-heal: once `cooldownMs` elapses, a single trial call in `half_open`
  determines whether to close again (`halfOpenSuccessesToClose`) — this is
  intentional throttling of the recovery probe, not a bug to route around.

## Rollback/escalation

- If the breaker keeps reopening after the underlying cause is
  apparently fixed, escalate to the operations manager — the fix may be
  incomplete, or the vendor is still degraded.

## Verification

- `provider.breaker.state` returns to `closed` and stays there.
- `provider.call.error.count` for the vendor returns to its baseline rate.
