import 'server-only';
import { apiCall } from './api';

/**
 * Pre-empted generation guards (P21.04 AC-4, P21.09 AC-4, P21.10 AC-4,
 * EX-P21-06) — "the screen never lets the user attempt an action the guard
 * will refuse" (§28.4). `apps/api`'s own G-1/G-2 guards (`FF-30`) are the
 * actual authority and re-check immediately before provider submission;
 * this is presentation only (NG2) — it reads the same signals the Portal
 * already fetches elsewhere (`GET /digital-twin/status`, `GET
 * /usage/current-cycle`, `GET /subscription`) and disables the control
 * *before* the API would refuse it, so the client never discovers the
 * refusal only after clicking Approve/Submit.
 *
 * Deliberately excludes `consent_revoked`: no `GET /consents` list endpoint
 * exists (`apps/web/src/app/portal/account/consent/page.tsx`'s own comment
 * — a consent is looked up by id, not enumerated), and P21 adds no new API
 * resource (NG1). A tenant's actual consent state is still fully enforced
 * server-side by the same G-1 guard.
 */

export type GenerationGuardReason = 'twin_revoked' | 'entitlement_exhausted' | 'subscription_suspended';

export interface GenerationGuardState {
  readonly blockedReason: GenerationGuardReason | null;
}

interface TwinStatusResponse {
  twin: { status: string } | null;
}
interface UsageCycleResponse {
  cycleId: string | null;
  remainingSeconds: number | null;
}
interface SubscriptionResponse {
  subscription: { paymentStatus: string } | null;
}

export async function getGenerationGuardState(cookieHeader: string): Promise<GenerationGuardState> {
  const [twinResult, cycleResult, subResult] = await Promise.allSettled([
    apiCall<TwinStatusResponse>('GET', '/digital-twin/status', { cookieHeader }),
    apiCall<UsageCycleResponse>('GET', '/usage/current-cycle', { cookieHeader }),
    apiCall<SubscriptionResponse>('GET', '/subscription', { cookieHeader }),
  ]);

  // Order matters only for which single reason is shown when more than one
  // would apply — twin loss is the most severe (nothing at all can generate).
  if (twinResult.status === 'fulfilled' && twinResult.value.body.twin?.status === 'revoked') {
    return { blockedReason: 'twin_revoked' };
  }
  if (subResult.status === 'fulfilled' && subResult.value.body.subscription?.paymentStatus === 'suspended') {
    return { blockedReason: 'subscription_suspended' };
  }
  if (
    cycleResult.status === 'fulfilled' &&
    cycleResult.value.body.cycleId !== null &&
    (cycleResult.value.body.remainingSeconds ?? 0) <= 0
  ) {
    return { blockedReason: 'entitlement_exhausted' };
  }
  return { blockedReason: null };
}
