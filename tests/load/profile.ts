/**
 * Class 14 load profile (P16.09 AC-4, OQ-P16-03).
 *
 * `testing-strategy.md` class 14 fixes *when* the suite runs and *what* it
 * verifies (NFR-01/02/03); it does not fix the profile's shape. No other
 * artifact names a concurrent-tenant or concurrent-user count, so this is
 * recorded here as an explicit operational decision, not derived from a
 * number written elsewhere — exactly what OQ-P16-03 asks for.
 *
 * Rationale for the numbers below:
 * - `aws-topology.md` §2.1: the MVP baseline is a *single* EC2 instance;
 *   an ALB/second instance is introduced only once gate G-A fires
 *   (`scalability-gates.md`: CPU > 60% or memory > 75% sustained). This
 *   profile is sized to validate the single-instance topology holds
 *   NFR-01/02/03 at early-production scale, not to find G-A's ceiling.
 * - `prd.md` §12.2: MVP is one portal user per tenant — so "concurrent
 *   tenants" and "concurrent portal sessions" are the same number, and the
 *   read/write mix a portal session drives (dashboard, content requests,
 *   calendar, usage) is the dominant Portal-side load shape.
 * - A second, smaller pool of internal (Studio/Control) sessions is mixed
 *   in: `architecture.md` §5.1/5.2 name Studio/Control as internal-role
 *   surfaces used by VYRA operations staff, a materially smaller
 *   population than the tenant base.
 * - Read/write ratio 70/30 mirrors the shape NFR-01 (read) and NFR-02
 *   (write) each name as a distinct target — most of what a session does
 *   is read (dashboards, lists, calendar), a minority creates/mutates
 *   (content requests, approvals, schedules).
 */

export interface LoadProfile {
  /** Recorded profile identity — bump when the shape changes materially. */
  version: string;
  concurrentTenants: number;
  /** Internal (Studio/Control) sessions layered on top of the tenant pool. */
  concurrentInternalSessions: number;
  /** Total concurrent virtual users == concurrentTenants (1 portal user each) + concurrentInternalSessions. */
  readWriteRatio: { read: number; write: number };
  durationSeconds: number;
  warmUpSeconds: number;
  /** Content/workflow mix — approximate share of write-path calls each scenario contributes. */
  contentWorkflowMix: Record<string, number>;
  /** Background workload represented by including its read-side polling endpoints in the mix (queues/QA/calendar reads) — no separate worker process is driven by this suite (out of scope: worker scheduling, a pre-existing gap recorded in P16's audit, not this suite's to close). */
  backgroundWorkloadNote: string;
}

export const LOAD_PROFILE: LoadProfile = {
  version: '2026-08-29.1',
  concurrentTenants: 20,
  concurrentInternalSessions: 10,
  readWriteRatio: { read: 0.7, write: 0.3 },
  durationSeconds: 300,
  warmUpSeconds: 30,
  contentWorkflowMix: {
    scheduleContentItem: 0.4,
    approveScript: 0.3,
    createContentRequest: 0.3,
  },
  backgroundWorkloadNote:
    'Studio queue/QA-queue reads and Portal calendar reads are included as read-path scenarios; ' +
    'this suite does not itself drive background workers (P16 audit records that several reconciliation ' +
    'loops have no running scheduler yet — a pre-existing gap this suite does not paper over).',
};
