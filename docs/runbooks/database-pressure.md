# Runbook — RDS CPU / connections

- **Alarm**: `observability.md` §4 "RDS CPU / connections" (≈ 60%+ sustained
  for 15 min, **medium**)
- **Owner/action**: on-call engineer

## Signal

`AWS/RDS CPUUtilization` or `AWS/RDS DatabaseConnections` on the
environment's single RDS instance (`aws-topology.md` §4: Single-AZ at MVP),
sustained past the configured threshold.

## Impact

This is a **scalability-gate observation trigger**
(`scalability-gates.md` §1 / gate **G-C**), not yet an incident: query
latency may be degrading, but nothing has failed. Left unaddressed, it can
progress to connection exhaustion (new requests fail) or query timeouts
surfacing as API 5xx.

## Diagnosis

1. Check `pg_stat_activity` for long-running or blocked queries — a single
   runaway query is the most common cause and is fixable without any
   infrastructure change.
2. Check whether a recent deploy introduced a missing index or an N+1 query
   pattern (`database-schema.md` §4's indexing principles: every hot
   `(tenant_id, <column>)` path should already have a composite index — a
   regression here is a code review gap, not a capacity gap).
3. Check connection count against the pool's configured `max`
   (`packages/database/src/pool.ts`, `DEFAULT_POOL_MAX`) across all five
   processes (`architecture.md` §2.1) — a connection leak (a pool never
   released) presents as sustained high connections with normal CPU.

## Safe remediation

- **Query-level fix** (preferred, no infrastructure change): kill a runaway
  query, ship an index migration, or fix a connection leak.
- **Gate G-C** (`scalability-gates.md`): if query plans are already reviewed
  and index work is exhausted, the sanctioned next step is scaling the RDS
  instance class, then a read replica for analytics — **only** with the
  triggering metric series recorded and an ADR amendment, per
  `scalability-gates.md` §4. Promoting without that record is itself an
  architecture violation, not just a process shortcut.

## Rollback/escalation

- An instance-class scale-up is a brief failover event (a few minutes of
  unavailability) — schedule it in a maintenance window, never as a
  same-second reaction to the alarm.
- If pressure is caused by an ongoing incident (not a query bug), escalate
  to the on-call engineer's lead per the standard incident process; this
  alarm alone does not justify a production change without review.

## Verification

- `CPUUtilization`/`DatabaseConnections` return below threshold and stay
  there for a full evaluation window.
- If a gate promotion occurred, an ADR amendment exists recording the
  trigger, the decision, and the metric series (`scalability-gates.md` §4).
