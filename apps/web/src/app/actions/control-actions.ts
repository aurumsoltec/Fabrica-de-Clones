'use server';

import { cookies } from 'next/headers';
import { apiCall, ApiError } from '../../lib/api';
import { CSRF_COOKIE_NAME } from '../../lib/session';

/**
 * Control server actions (P15.19 — the real slice). `POST /control/users/
 * {id}/roles` and `POST /control/users/{id}/sessions/revoke` are the two
 * Control routes this session found genuinely implemented in apps/api.
 *
 * P15.19 AC-1 — "re-assert MFA before submission": `SessionGuard` already
 * requires `mfaVerified === true` for every authenticated route, session-
 * wide (`session.guard.ts`'s "I-ID2 is enforced for the whole session");
 * `roleChangeRequestSchema` carries no separate MFA-code field for a
 * genuine step-up challenge, so there is no additional backend mechanism to
 * call here beyond what `middleware.ts` already guarantees before this
 * screen is even reachable. Building a second, client-only "re-enter your
 * code" prompt with nothing on the server to verify it against would be a
 * fabricated control, not a real one — not added.
 */

async function cookieHeader(): Promise<string> {
  const jar = await cookies();
  return jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
}

async function csrfToken(): Promise<string | null> {
  const jar = await cookies();
  return jar.get(CSRF_COOKIE_NAME)?.value ?? null;
}

export interface FormActionState {
  error: string | null;
}

/**
 * P23.01 (RISK-11) — the real MFA re-assertion call, `POST /auth/mfa/
 * challenge`. `MfaService.challenge` verifies a *fresh* TOTP step
 * (replay-guarded against `mfaLastUsedStep`) and marks the session
 * `mfaVerified` again — the same mechanism login's own step-up challenge
 * uses. Returns a plain boolean rather than throwing: `SensitiveActionButton`
 * (`@vyra/ui`) treats "verification failed" as an ordinary outcome to show
 * inline, not an exceptional one.
 */
export async function reassertMfaAction(code: string): Promise<boolean> {
  try {
    await apiCall('POST', '/auth/mfa/challenge', {
      body: { code },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
    return true;
  } catch {
    return false;
  }
}

export async function changeRoleAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const userId = String(formData.get('userId') ?? '');
  const internalRole = String(formData.get('internalRole') ?? '');
  try {
    await apiCall('POST', `/control/users/${userId}/roles`, {
      body: { internalRole },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

export async function revokeUserSessionsAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const userId = String(formData.get('userId') ?? '');
  try {
    await apiCall('POST', `/control/users/${userId}/sessions/revoke`, {
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/** `POST /control/tenants` — SUPER_ADMIN (api-contracts.md §5). */
export async function createTenantAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const name = String(formData.get('name') ?? '');
  const slug = String(formData.get('slug') ?? '');
  try {
    await apiCall('POST', '/control/tenants', {
      body: { name, slug },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/** `PATCH /control/tenants/{id}/status` — ADMIN, audited (api-contracts.md §5). */
export async function updateTenantStatusAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const tenantId = String(formData.get('tenantId') ?? '');
  const status = String(formData.get('status') ?? '');
  try {
    await apiCall('PATCH', `/control/tenants/${tenantId}/status`, {
      body: { status },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/**
 * P23.05 — powers the change-impact preview with a real `GET /control/
 * usage?tenantId=` read (the only usage read route; there is no bulk
 * "every tenant assigned to this plan" route to enumerate — NG1). Returns
 * `null` on any error rather than throwing: the impact preview treats "could
 * not verify" as its own state, never a fabricated zero.
 */
export async function fetchTenantUsageAction(
  tenantId: string,
): Promise<{ entitlementSeconds: number | null; remainingSeconds: number | null; consumedSeconds: number | null } | null> {
  try {
    const query = new URLSearchParams({ tenantId });
    const result = await apiCall<{ balance: { entitlementSeconds: number | null; remainingSeconds: number | null } }>(
      'GET',
      `/control/usage?${query.toString()}`,
      { cookieHeader: await cookieHeader() },
    );
    const { entitlementSeconds, remainingSeconds } = result.body.balance;
    const consumedSeconds =
      entitlementSeconds !== null && remainingSeconds !== null ? entitlementSeconds - remainingSeconds : null;
    return { entitlementSeconds, remainingSeconds, consumedSeconds };
  } catch {
    return null;
  }
}

/** `POST /control/subscriptions` — ADMIN (api-contracts.md §5). */
export async function createSubscriptionAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const tenantId = String(formData.get('tenantId') ?? '');
  const planId = String(formData.get('planId') ?? '');
  const customMinutesRaw = formData.get('customMinutesPerCycle');
  const customMinutesPerCycle =
    customMinutesRaw && String(customMinutesRaw).trim() !== '' ? Number(customMinutesRaw) : undefined;
  try {
    await apiCall('POST', '/control/subscriptions', {
      body: { tenantId, planId, ...(customMinutesPerCycle !== undefined ? { customMinutesPerCycle } : {}) },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/** `PATCH /control/subscriptions/{id}/payment` — ADMIN (api-contracts.md §5). */
export async function updatePaymentStatusAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const subscriptionId = String(formData.get('subscriptionId') ?? '');
  const tenantId = String(formData.get('tenantId') ?? '');
  const paymentStatus = String(formData.get('paymentStatus') ?? '');
  try {
    await apiCall('PATCH', `/control/subscriptions/${subscriptionId}/payment`, {
      body: { tenantId, paymentStatus },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/** `POST /control/usage/adjustments` — ADMIN, audited, Idempotency-Key (api-contracts.md §5). */
export async function recordUsageAdjustmentAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const tenantId = String(formData.get('tenantId') ?? '');
  const cycleId = String(formData.get('cycleId') ?? '');
  const seconds = Number(formData.get('seconds') ?? 0);
  const direction = String(formData.get('direction') ?? '');
  const reasonCode = String(formData.get('reasonCode') ?? '');
  try {
    await apiCall('POST', '/control/usage/adjustments', {
      body: { tenantId, cycleId, seconds, direction, reasonCode },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
      idempotencyKey: crypto.randomUUID(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/** `PATCH /control/billing-cycles/{id}/revenue` — ADMIN, audited (ADR-0036, P15.17). Manual, never a gateway, never inferred. */
export async function setContractedRevenueAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const cycleId = String(formData.get('cycleId') ?? '');
  const tenantId = String(formData.get('tenantId') ?? '');
  const amountMicros = String(formData.get('amountMicros') ?? '');
  const currency = String(formData.get('currency') ?? '');
  try {
    await apiCall('PATCH', `/control/billing-cycles/${cycleId}/revenue`, {
      body: { tenantId, amountMicros, currency },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

export interface RevokeConsentResult {
  propagationState: 'pending' | 'succeeded' | 'failed';
  twin: { bound: boolean; propagationState: 'pending' | 'succeeded' | 'failed' | null };
  voice: { bound: boolean; propagationState: 'pending' | 'succeeded' | 'failed' | null };
}

export interface RevokeConsentState {
  error: string | null;
  result: RevokeConsentResult | null;
}

/**
 * `POST /control/consents/{id}/revoke` — SUPER_ADMIN, audited, ADR-0024:
 * irreversible. P22.09 AC-6 — surfaces `RevocationService.revoke`'s own
 * per-target propagation (twin/voice), the same cascade `apps/api` already
 * performs; this action only reports it, it never re-decides it.
 */
export async function revokeConsentAction(_prev: RevokeConsentState, formData: FormData): Promise<RevokeConsentState> {
  const consentId = String(formData.get('consentId') ?? '');
  const tenantId = String(formData.get('tenantId') ?? '');
  const reason = String(formData.get('reason') ?? '');
  try {
    const response = await apiCall<RevokeConsentResult>('POST', `/control/consents/${consentId}/revoke`, {
      body: { tenantId, reason },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
    return { error: null, result: response.body };
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error', result: null };
  }
}
