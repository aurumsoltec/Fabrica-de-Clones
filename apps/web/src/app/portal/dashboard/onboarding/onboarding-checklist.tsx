import Link from 'next/link';
import { LFocus, translate, type StringKey } from '@vyra/ui';
import { Meter } from '@vyra/ui/charts';
import type { OnboardingSnapshot, OnboardingStep } from '../../../../lib/onboarding';
import { ONBOARDING_STEP_EXPECTED_SECONDS, SUPPORT_CONTACT_MAILTO } from '../../../../lib/onboarding';
import { StepCard } from './step-card';
import { OnboardingStepTimer } from './onboarding-step-timer';
import { KnowledgeUploader } from './knowledge-uploader';
import { ChannelConnector } from './channel-connector';

/**
 * §31.2 `portal-onboarding` — the six-step activation checklist. This *is*
 * the Portal home while incomplete (AC-5): `dashboard/page.tsx` renders this
 * in place of the ordinary dashboard, never alongside it.
 */

const TITLE_KEY: Readonly<Record<OnboardingStep['id'], StringKey>> = {
  account: 'onboarding.stepAccountTitle',
  consent: 'onboarding.stepConsentTitle',
  twin: 'onboarding.stepTwinTitle',
  voice: 'onboarding.stepVoiceTitle',
  knowledge: 'onboarding.stepKnowledgeTitle',
  channels: 'onboarding.stepChannelsTitle',
};
const UNLOCK_KEY: Readonly<Record<OnboardingStep['id'], StringKey>> = {
  account: 'onboarding.stepAccountUnlock',
  consent: 'onboarding.stepConsentUnlock',
  twin: 'onboarding.stepTwinUnlock',
  voice: 'onboarding.stepVoiceUnlock',
  knowledge: 'onboarding.stepKnowledgeUnlock',
  channels: 'onboarding.stepChannelsUnlock',
};

function stepById(steps: OnboardingSnapshot['steps'], id: OnboardingStep['id']): OnboardingStep {
  const step = steps.find((s) => s.id === id);
  if (!step) throw new Error(`onboarding step "${id}" missing from snapshot`);
  return step;
}

export function OnboardingChecklist({ snapshot }: { snapshot: OnboardingSnapshot }) {
  const { steps } = snapshot;
  // AC-3: knowledge is excluded from both the "done" denominator's target
  // and completion — it warns, never blocks (data, not copy).
  const requiredSteps = steps.filter((s) => s.id !== 'knowledge');
  const doneCount = steps.filter((s) => s.state === 'done').length;

  const account = stepById(steps, 'account');
  const consent = stepById(steps, 'consent');
  const twin = stepById(steps, 'twin');
  const voice = stepById(steps, 'voice');
  const knowledge = stepById(steps, 'knowledge');
  const channels = stepById(steps, 'channels');

  return (
    <LFocus>
      {/* §31.2 — 760px focus column; `LayoutShell` names the layout, this screen owns the measure. */}
      <div style={{ maxWidth: 760, marginInline: 'auto' }}>
      <h2 className="vyra-type-heading-xl">{translate('onboarding.title')}</h2>
      <Meter
        label={translate('onboarding.progressLabel', undefined, { done: doneCount, total: steps.length })}
        value={doneCount}
        target={requiredSteps.length}
        max={steps.length}
      />

      <ol className="vyra-onboarding-step-list">
        <li>
          <StepCard
            index={1}
            title={translate(TITLE_KEY.account)}
            unlockStatement={translate(UNLOCK_KEY.account)}
            state={account.state}
            action={
              account.state !== 'done' ? (
                <Link href="/portal/account/profile" className="vyra-button vyra-button-primary">
                  {translate('onboarding.accountAction')}
                </Link>
              ) : undefined
            }
          />
        </li>
        <li>
          <StepCard
            index={2}
            title={translate(TITLE_KEY.consent)}
            unlockStatement={translate(UNLOCK_KEY.consent)}
            state={consent.state}
            action={
              consent.state !== 'done' ? (
                <Link href="/portal/account/consent" className="vyra-button vyra-button-primary">
                  {translate('onboarding.consentAction')}
                </Link>
              ) : undefined
            }
          />
        </li>
        {/* AC-2 — steps 3/4 are VYRA-owned: no client action is ever rendered for them. */}
        <li>
          <StepCard index={3} title={translate(TITLE_KEY.twin)} unlockStatement={translate(UNLOCK_KEY.twin)} state={twin.state}>
            {twin.state === 'waiting_on_vyra' && (
              <OnboardingStepTimer
                stepId="twin"
                expectedSeconds={ONBOARDING_STEP_EXPECTED_SECONDS.twin}
                label={translate('onboarding.waitingOnVyraLabel')}
                contactHref={SUPPORT_CONTACT_MAILTO}
              />
            )}
            {twin.state === 'blocked' && (
              <a href={SUPPORT_CONTACT_MAILTO} className="vyra-button vyra-button-secondary">
                {translate('onboarding.contactVyra')}
              </a>
            )}
          </StepCard>
        </li>
        <li>
          <StepCard index={4} title={translate(TITLE_KEY.voice)} unlockStatement={translate(UNLOCK_KEY.voice)} state={voice.state}>
            {voice.state === 'waiting_on_vyra' && (
              <OnboardingStepTimer
                stepId="voice"
                expectedSeconds={ONBOARDING_STEP_EXPECTED_SECONDS.voice}
                label={translate('onboarding.waitingOnVyraLabel')}
                contactHref={SUPPORT_CONTACT_MAILTO}
              />
            )}
            {voice.state === 'blocked' && (
              <a href={SUPPORT_CONTACT_MAILTO} className="vyra-button vyra-button-secondary">
                {translate('onboarding.contactVyra')}
              </a>
            )}
          </StepCard>
        </li>
        <li>
          <StepCard
            index={5}
            title={translate(TITLE_KEY.knowledge)}
            unlockStatement={translate(UNLOCK_KEY.knowledge)}
            state={knowledge.state}
          >
            {/* AC-3 — knowledge warns, never blocks; the copy says so explicitly rather than implying it via a disabled control. */}
            <p className="vyra-type-body-sm">{translate('onboarding.knowledgeWarning')}</p>
            <KnowledgeUploader existing={snapshot.knowledgeSources} />
          </StepCard>
        </li>
        <li>
          <StepCard
            index={6}
            title={translate(TITLE_KEY.channels)}
            unlockStatement={translate(UNLOCK_KEY.channels)}
            state={channels.state}
          >
            <ChannelConnector connections={snapshot.socialConnections} />
          </StepCard>
        </li>
      </ol>
      </div>
    </LFocus>
  );
}
