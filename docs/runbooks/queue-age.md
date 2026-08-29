# Runbook — Queue oldest-message age

- **Alarm**: `observability.md` §4 "Queue oldest-message age" (> 60s for
  10 min, **high**)
- **Owner/action**: on-call engineer

## Signal

`AWS/SQS ApproximateAgeOfOldestMessage` on any of the nine queues
(`aws-topology.md` §6), sustained above threshold.

## Impact

Work is queueing faster than it drains. Left unaddressed, messages
eventually hit `maxReceiveCount` and move to the DLQ
(`dlq-redrive.md`), or user-visible latency grows (a portal user waiting on
a script/render that has not started processing yet).

## Diagnosis

1. Identify the queue from the alarm dimension and its consumer
   (`aws-topology.md` §6: e.g. `video-render` → `worker-media`).
2. Check whether the consumer process is actually running and healthy
   (liveness signal, `P1.09`) — a crashed or stuck worker is the simplest
   cause and has nothing to do with queue capacity.
3. Check the provider's own rate limits / breaker state for that queue's
   work — **`scalability-gates.md` gate G-F explicitly requires checking
   provider rate limits first**, because the bottleneck is often external,
   not a consumer capacity problem.

## Safe remediation

- **Consumer down**: restart it; this is the majority case and requires no
  scaling decision.
- **Provider-limited**: nothing to scale — wait for the provider's rate
  limit window, or reduce submission rate at the source if it is
  self-inflicted (e.g., a batch operation firing too many requests at once).
- **Genuine consumer capacity gate** (gate **G-F**, `scalability-gates.md`):
  once provider limits are ruled out, scale worker concurrency first, then
  split the queue — recorded with the triggering metric series and an ADR
  amendment, same discipline as every other gate promotion.

## Rollback/escalation

- Scaling worker concurrency is reversible (scale back down once the
  backlog clears) and carries no data-safety risk — every handler is
  idempotent (`architecture.md` §7), so a concurrency change never risks a
  duplicate effect.
- If the backlog is large enough that messages are approaching
  `maxReceiveCount`, prioritize draining over root-causing — a DLQ'd message
  is recoverable (`dlq-redrive.md`) but adds operator work.

## Verification

- `ApproximateAgeOfOldestMessage` returns below threshold and queue depth
  trends back toward its baseline.
- No corresponding DLQ growth during the incident (would indicate messages
  aged out before the fix took effect).
