# Runbook — Provider auth error

- **Alarm**: `observability.md` §4 "Provider auth error" (any, **critical**)
- **Owner/action**: on-call engineer, escalate to operations manager

## Signal

`provider.call.error.count` (P16.01) with dimension `errorClass=authentication`,
any occurrence. `workflows-state-machines.md` §5 marks
`ProviderAuthenticationError` **not retryable**: "DLQ + alarm; never retried
blindly" — this alarm exists precisely because the resilience framework
(`packages/providers/src/resilience.ts`) will not retry it for you.

## Impact

Every call to the affected vendor (HeyGen, ElevenLabs, an LLM, Meta, TikTok)
fails immediately until the credential is fixed. The circuit breaker opens
after `failureThreshold` consecutive failures (`provider-architecture.md`
§5), so this alarm is usually accompanied by "Provider breaker open" firing
moments later — the two are the same incident, not two.

## Diagnosis

1. Confirm which vendor from the alarm/metric dimension.
2. Check whether the credential was recently rotated
   (`security-architecture.md` §4: "Rotation: ... provider keys on demand
   with a documented runbook" — this is that runbook) and the new value was
   not yet propagated to Secrets Manager, or was propagated with a typo.
3. Check the vendor's own status page for an outage that could present as
   an auth failure (rare, but rule it out before rotating a credential that
   was not actually the problem).

## Safe remediation

1. Confirm the correct credential value out-of-band (the vendor's own
   dashboard), never from a log line — `FF-20`'s redaction layer guarantees
   no credential ever appears in a log in the first place.
2. Update the secret at its Secrets Manager path
   (`/vyra/<environment>/<VENDOR>_API_KEY` or `_ACCESS_TOKEN` —
   `infra/modules/secrets/secrets.json` names the exact key per vendor).
   Never place the value in a ticket, a chat message or this runbook.
3. The next call picks up the new secret value through
   `packages/config`'s `SecretResolver` (ADR-0022) — no redeploy is required
   for a Secrets Manager value change, only for a code change.
4. Confirm the circuit breaker closes (`provider.breaker.state` returns to
   `closed`) once calls start succeeding again.

## Rollback/escalation

- If the credential is confirmed correct and calls still fail, escalate to
  the vendor's own support channel — this is now a vendor-side incident, not
  a VYRA misconfiguration.
- If DLQ'd messages accumulated during the outage, follow `dlq-redrive.md`
  once the credential is fixed — do not redrive before confirming the fix,
  or the same messages simply re-DLQ.

## Verification

- `provider.call.error.count` with `errorClass=authentication` returns to
  zero for a full evaluation window.
- `provider.breaker.state` shows `closed`.
- No credential value appears anywhere in the incident record — only the
  Secrets Manager **path** that was rotated.
