# Runbook — Compute CPU/memory

- **Alarm**: `observability.md` §4 "Compute CPU/memory" (CPU > 60% or memory
  > 75% sustained for 15 min, **medium**)
- **Owner/action**: on-call engineer

## Signal

`AWS/EC2 CPUUtilization` or `CWAgent mem_used_percent` on the single EC2
instance (`aws-topology.md` §2 — one instance runs all five processes at
MVP: `apps/web`, `apps/api`, `worker-ai`, `worker-media`, `worker-social`).

## Impact

A **scalability-gate observation trigger** (gate **G-A**,
`scalability-gates.md`). Every process is stateless (`NFR-11`, verified by
`FF-21`), so this is never a data-safety concern — only a capacity one.

## Diagnosis

1. Identify which process is consuming the resource (`docker stats` or the
   equivalent per-container view) — a single runaway worker is a different
   fix than genuine aggregate load.
2. Check for a stuck/looping job (e.g., a reconciler retrying without
   backoff, a knowledge-ingestion pipeline processing an oversized upload)
   before assuming this is organic growth.

## Safe remediation

- **One process misbehaving**: restart it; graceful drain
  (`P1.09`) makes this safe with no in-flight work lost past the drain
  timeout.
- **Genuine aggregate load, sessions already server-side, no local state
  verified** (gate **G-A** precondition, already true by construction): add
  an ALB and a second EC2 instance — recorded with the triggering metric
  series and an ADR amendment.

## Rollback/escalation

- A process restart is always safe and reversible.
- Do not promote to G-A on a single traffic spike (`scalability-gates.md`
  §3's anti-gates) — confirm sustained pressure across multiple evaluation
  windows first.

## Verification

- CPU/memory return below threshold and stay there.
- If G-A was promoted, the ADR amendment records the metric series that
  triggered it.
