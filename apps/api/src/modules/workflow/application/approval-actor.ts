import { getApprovalPolicy, type TenantTransaction } from '@vyra/database';
import type { TransitionActor } from '../domain/actor';

/**
 * P8.09 — "portal user; or system when policy = AUTO" (T05/T15's "A"
 * column). A portal user is always allowed regardless of policy (AC-1: the
 * tenant's own acceptance step is theirs to exercise manually even when
 * their policy is AUTO). `system` is allowed only when the relevant policy
 * step is AUTO — a `MANUAL` tenant's item can never be approved by anything
 * but its own portal user.
 */
export async function scriptApprovalActorAllowed(
  actor: TransitionActor,
  tx: TenantTransaction,
): Promise<boolean> {
  if (actor.kind === 'user') return actor.roles.includes('portal_user');
  const policy = await getApprovalPolicy(tx);
  return policy.scriptApprovalMode === 'AUTO';
}

export async function videoApprovalActorAllowed(
  actor: TransitionActor,
  tx: TenantTransaction,
): Promise<boolean> {
  if (actor.kind === 'user') return actor.roles.includes('portal_user');
  const policy = await getApprovalPolicy(tx);
  return policy.videoApprovalMode === 'AUTO';
}
