# Runbook — DLQ non-empty

- **Alarm**: `observability.md` §4 "DLQ non-empty" (any message, **high**)
- **Owner/action**: on-call engineer
- **Closes**: the `P7.03`/`P22` DLQ-redrive dependency; `P16.03` AC-2

## Signal

`AWS/SQS ApproximateNumberOfMessagesVisible` on any `<queue>-dlq` (aws-topology.md
§6 names nine: `knowledge-ingest`, `content-generate`, `voice-synthesize`,
`video-render`, `media-ingest`, `publish`, `metrics-collect`,
`webhook-process`, `notification-send`) is greater than zero.

## Impact

Work on that queue stopped retrying and a human decision is required before
it resumes. Nothing else is affected — the source queue and every other
queue keep flowing. No usage is at risk: `usage-ledger.md`'s consumption
rule only commits on a provider-reported completed generation (T11), never
on message delivery, so a DLQ'd message never double-charges by itself.

## Diagnosis

1. Identify the queue from the alarm's dimension (`QueueName` on the DLQ,
   e.g. `vyra-production-video-render-dlq`).
2. Read a sample of DLQ messages (`ReceiveMessage`, do **not** delete) and
   inspect the `errorClass` recorded by `moveToDlq`
   (`packages/database/src/queue/messages.ts`) — this is the actual failure
   reason, not a guess.
3. Cross-reference `errorClass` against `workflows-state-machines.md` §5's
   retry table:
   - `ProviderAuthenticationError` / `ProviderQuotaExceeded` — see
     `provider-authentication-failure.md` / `provider-low-balance.md` first;
     redriving without fixing the credential/quota just re-DLQs the message.
   - `ProviderRejected` — a terminal, non-retryable provider decision;
     redriving will not help. Escalate to the operations manager instead of
     redriving.
   - Anything else (`ProviderTimeout`, `ProviderUnavailable`,
     `ProviderError`, or an application exception) — likely transient or a
     bug already fixed by a deploy; safe to redrive once the cause is
     understood.

## Safe remediation — redrive

Every handler `consumeOnce` (`packages/database/src/worker-harness.ts`)
dispatches to is **idempotent under its `architecture.md` §7 key** (P7.05,
ADR-0030): the idempotency key is derived from the message's own content
(e.g. `attemptId`, `scriptId+approve`), not from delivery count, so
redelivering the same message through the source queue reprocesses it with
**exactly one effect** — a second delivery of an already-applied transition
is a no-op returning the current state, per `workflows-state-machines.md`
§1 rule 3.

1. Confirm the root cause is resolved (a fixed deploy, a restored provider
   credential, a cleared quota).
2. Redrive the DLQ back to its source queue (`StartMessageMoveTask` or the
   AWS Console "Start DLQ redrive" action) — this preserves message order
   and does not require reading/re-publishing message bodies by hand.
3. Watch `queue.depth` (P16.01) and the DLQ's own `ApproximateNumberOf-
   MessagesVisible` drain back toward zero; watch for the alarm re-firing,
   which would mean the same messages failed again.

## Rollback/escalation

- If a redrive re-DLQs the same messages, stop: the cause was not actually
  fixed. Escalate to the operations manager rather than redriving again.
- If the DLQ contains a mix of unrelated failures, redrive is still safe:
  each message reprocesses independently and a message whose cause is not
  yet fixed simply DLQs again without side effects on the others.
- No credential appears in this runbook or in a DLQ message body a human
  reads: provider credentials are ciphertext or Secrets Manager references
  only (`security-architecture.md` §4, §5).

## Verification

- DLQ depth returns to zero and stays there for one full alarm evaluation
  window (10 minutes).
- The source queue's `queue.receive_count` for the redriven messages shows
  exactly one additional successful delivery, not a growing count.
- **Drill record**: no DLQ redrive drill has been exercised against a live
  environment yet — `P17`'s staging environment is the prerequisite
  (external gate, `P16.10`). This runbook is code-complete and its
  idempotency claim is proven by `test/queue/sqs-retry-dlq.integration.test.ts`
  and each transition's class-5 "repeat trigger" test, not yet by a live
  redrive rehearsal.
