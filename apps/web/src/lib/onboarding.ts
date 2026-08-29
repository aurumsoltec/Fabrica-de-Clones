import 'server-only';
import { cookies } from 'next/headers';
import { apiCall } from './api';
import { resolveSession, ONBOARDING_COMPLETION_SEEN_COOKIE_NAME } from './session';

/**
 * P21.02 — the six-step activation spine (§30.1). Composes signals from
 * routes the Portal already calls elsewhere (NG1: no new API resource):
 * `GET /auth/session` (MFA), `GET /digital-twin/status` (twin + voice),
 * `GET /knowledge-sources` and `GET /social-connections`.
 *
 * Two real contract gaps this composition works around rather than papers
 * over (documented here so a future story that adds the missing routes can
 * find every caller):
 *
 * 1. There is no `GET /consents` list/discovery route — only `GET
 *    /consents/{id}` (`portal-governance.controller.ts`'s own comment,
 *    mirrored by `lib/generation-guard.ts`). Step 2's `done` state is
 *    therefore *inferred*: `StudioGovernanceController`'s doc comment on
 *    `POST /studio/digital-twins/{id}/provision` states provisioning
 *    "requires an active consent_id to already exist" — so a twin or voice
 *    record existing at all (any status, including `provisioning`) is proof
 *    consent was granted. A tenant with no twin/voice record yet and no
 *    consent is indistinguishable from one still waiting on VYRA to start
 *    provisioning; both correctly render step 2 as not yet done.
 * 2. `DigitalTwinService.getStatus`/`VoiceCloneService.getStatus` return no
 *    timestamp (no `provisioningStartedAt`), so this module cannot compute a
 *    true server-side elapsed time for steps 3/4. `onboarding-step-timer.tsx`
 *    tracks "first observed by this browser" in `localStorage` instead — an
 *    honest per-viewer proxy, not a source of truth, same category as
 *    `portal-topbar-extras.tsx`'s client-side notification read-state.
 */

export type OnboardingStepId = 'account' | 'consent' | 'twin' | 'voice' | 'knowledge' | 'channels';
export type OnboardingStepState = 'todo' | 'waiting_on_vyra' | 'blocked' | 'done';

export interface OnboardingStep {
  readonly id: OnboardingStepId;
  /** §30.1's "Owner" column — who acts, not merely who benefits. */
  readonly owner: 'client' | 'vyra';
  readonly state: OnboardingStepState;
  /** §30.1's "Blocks" column, in data — knowledge is the one step that never blocks. */
  readonly blocking: boolean;
}

export interface OnboardingKnowledgeSource {
  readonly id: string;
  readonly kind: string;
  readonly status: string;
  readonly declaredByteSize: number;
  readonly createdAt: string;
}

export interface OnboardingSocialConnection {
  readonly id: string;
  readonly platform: string;
  readonly status: string;
}

export const SOCIAL_PLATFORMS = ['instagram', 'facebook', 'tiktok'] as const;

export interface OnboardingSnapshot {
  readonly steps: readonly OnboardingStep[];
  /**
   * All steps except `knowledge` are `done` (AC-3: knowledge warns, never
   * blocks completion). This is the signal `dashboard/page.tsx` uses to
   * decide whether the checklist or the ordinary dashboard is the Portal
   * home (AC-5).
   */
  readonly complete: boolean;
  readonly knowledgeSources: readonly OnboardingKnowledgeSource[];
  readonly socialConnections: readonly OnboardingSocialConnection[];
}

interface TwinStatusResponse {
  twin: { status: string } | null;
  voice: { status: string } | null;
}
interface KnowledgeListResponse {
  data: readonly OnboardingKnowledgeSource[];
}
interface SocialConnectionListResponse {
  data: readonly OnboardingSocialConnection[];
}

const TWIN_BLOCKED_STATUSES = new Set(['suspended', 'revoked', 'failed']);
const VOICE_BLOCKED_STATUSES = new Set(['suspended', 'revoked', 'failed']);

export async function getOnboardingSnapshot(cookieHeader: string): Promise<OnboardingSnapshot> {
  const [session, twinResult, knowledgeResult, channelsResult] = await Promise.all([
    resolveSession(cookieHeader),
    apiCall<TwinStatusResponse>('GET', '/digital-twin/status', { cookieHeader }).catch(() => null),
    apiCall<KnowledgeListResponse>('GET', '/knowledge-sources', { cookieHeader }).catch(() => null),
    apiCall<SocialConnectionListResponse>('GET', '/social-connections', { cookieHeader }).catch(() => null),
  ]);

  const mfaVerified = session?.mfaVerified ?? false;
  const twinStatus = twinResult?.body.twin?.status ?? null;
  const voiceStatus = twinResult?.body.voice?.status ?? null;
  const knowledgeSources = knowledgeResult?.body.data ?? [];
  const socialConnections = channelsResult?.body.data ?? [];
  const knowledgeSourceCount = knowledgeSources.length;
  const connectedChannels = socialConnections.filter((c) => c.status !== 'revoked').length;

  // Gap 1 above: any twin/voice record at all is the only available proof
  // consent was granted (no direct discovery route exists).
  const consentInferredGranted = twinStatus !== null || voiceStatus !== null;

  const accountStep: OnboardingStep = {
    id: 'account',
    owner: 'client',
    blocking: true,
    state: mfaVerified ? 'done' : 'todo',
  };

  const consentStep: OnboardingStep = {
    id: 'consent',
    owner: 'client',
    blocking: true,
    state: consentInferredGranted ? 'done' : 'todo',
  };

  const twinStep: OnboardingStep = {
    id: 'twin',
    owner: 'vyra',
    blocking: true,
    state:
      twinStatus === 'active'
        ? 'done'
        : twinStatus !== null && TWIN_BLOCKED_STATUSES.has(twinStatus)
          ? 'blocked'
          : 'waiting_on_vyra',
  };

  const voiceStep: OnboardingStep = {
    id: 'voice',
    owner: 'vyra',
    blocking: true,
    state:
      voiceStatus === 'ready'
        ? 'done'
        : voiceStatus !== null && VOICE_BLOCKED_STATUSES.has(voiceStatus)
          ? 'blocked'
          : 'waiting_on_vyra',
  };

  const knowledgeStep: OnboardingStep = {
    id: 'knowledge',
    owner: 'client',
    blocking: false,
    state: knowledgeSourceCount > 0 ? 'done' : 'todo',
  };

  const channelsStep: OnboardingStep = {
    id: 'channels',
    owner: 'client',
    blocking: true,
    state: connectedChannels > 0 ? 'done' : 'todo',
  };

  const steps = [accountStep, consentStep, twinStep, voiceStep, knowledgeStep, channelsStep] as const;
  const complete = steps.filter((s) => s.id !== 'knowledge').every((s) => s.state === 'done');

  return { steps, complete, knowledgeSources, socialConnections };
}

// Referenced by the waiting-on-VYRA timer to distinguish "still within the
// expected window" from the AC-4 "we're on it" overdue state. Configuration
// with a documented default (same pattern as `ASM-P21-03`/`OQ-PX-03`) — the
// exact SLA is a product decision this codebase does not fix elsewhere.
export const ONBOARDING_STEP_EXPECTED_SECONDS: Readonly<Record<'twin' | 'voice', number>> = {
  twin: 24 * 60 * 60,
  voice: 4 * 60 * 60,
};

/**
 * AC-4's "contact action" destination. No support-channel resource exists
 * anywhere else in this codebase (grepped before adding this) — configuration
 * with a documented placeholder, same category as the SLA constants above,
 * rather than a literal scattered across components.
 */
export const SUPPORT_CONTACT_MAILTO = 'mailto:suporte@vyra.com.br';

/** AC-6/AE — reads the durable "already shown" cookie (`ONBOARDING_COMPLETION_SEEN_COOKIE_NAME`). */
export async function hasSeenOnboardingCompletion(): Promise<boolean> {
  const jar = await cookies();
  return jar.get(ONBOARDING_COMPLETION_SEEN_COOKIE_NAME)?.value === '1';
}
