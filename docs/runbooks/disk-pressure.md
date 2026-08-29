# Runbook — Disk

- **Alarm**: `observability.md` §4 "Disk" (> 70%, **medium**)
- **Owner/action**: on-call engineer

## Signal

`CWAgent disk_used_percent` on the single EC2 instance.

## Impact

Every application process is stateless and media never persists to local
disk (`NFR-11`, `FF-21`) — disk pressure here is almost always Docker image
layers, container logs, or the OS itself, never business data. Left
unaddressed, the instance can run out of disk and fail health checks.

## Diagnosis

1. `docker system df` — check reclaimable image/build-cache space first;
   this is the most common cause after repeated deploys.
2. Check container log volume if log rotation is misconfigured (structured
   logs are JSON lines to stdout, `observability.md` §1 — retention/rotation
   is the container runtime's job, not the application's).
3. Confirm no process is writing to local disk at all — `FF-21`'s own
   integration test already proves the media pipeline does not; if disk
   usage is business-data-shaped, that is a regression to fix in code, not
   an operations action.

## Safe remediation

- `docker system prune` (images/build cache only, never a running
  container's data) reclaims space immediately and safely.
- Rotate or truncate accumulated logs if rotation is misconfigured.

## Rollback/escalation

- If disk pressure recurs shortly after cleanup, escalate — it likely means
  something is writing where it should not, which is a code defect (a
  regression against `FF-21`), not an operations problem to keep cleaning up.

## Verification

- `disk_used_percent` drops below 70% and stays there across normal deploy
  cycles.
