import { Card, translate, type StringKey } from '@vyra/ui';
import type { OnboardingStepState } from '../../../../lib/onboarding';

/**
 * §31.2 `StepCard` — one of the six activation-spine cards. AC-1: every card
 * states its own state and what it unlocks, not merely that it is
 * incomplete. AC-2: a VYRA-owned step in `waiting_on_vyra`/`blocked` never
 * receives an `action` prop from its caller — there is structurally no
 * client action to render for it.
 */

const STATE_LABEL_KEY: Readonly<Record<OnboardingStepState, StringKey>> = {
  todo: 'onboarding.stateTodo',
  waiting_on_vyra: 'onboarding.stateWaitingOnVyra',
  blocked: 'onboarding.stateBlocked',
  done: 'onboarding.stateDone',
};

export function StepCard({
  index,
  title,
  unlockStatement,
  state,
  action,
  children,
}: {
  index: number;
  title: string;
  unlockStatement: string;
  state: OnboardingStepState;
  action?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div data-onboarding-step={index} data-onboarding-step-state={state}>
      <Card variant="object" eyebrow={translate('onboarding.stepEyebrow', undefined, { index })} title={title}>
        <p className="vyra-type-label-md vyra-onboarding-step-state" data-state={state}>
          {translate(STATE_LABEL_KEY[state])}
        </p>
        <p className="vyra-type-body-sm vyra-onboarding-unlock">{unlockStatement}</p>
        {children}
        {action}
      </Card>
    </div>
  );
}
