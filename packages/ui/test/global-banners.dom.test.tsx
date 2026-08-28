import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  GlobalBannerRegion, visibleConditions, conditionReason, isConditionBlocking,
  GLOBAL_CONDITION_TYPES, type GlobalCondition,
} from '../src/index';

/** P20.07 — global condition banners. */

describe('AC-1 — one banner at a time, severity-ordered', () => {
  it('renders only the most severe of several simultaneous conditions', () => {
    const conditions: GlobalCondition[] = [
      { type: 'twin_not_active' },
      { type: 'subscription_suspended', onAction: () => {} },
      { type: 'entitlement_exhausted', onAction: () => {} },
    ];
    render(<GlobalBannerRegion surface="portal" conditions={conditions} />);
    expect(screen.queryAllByRole('alert').length + screen.queryAllByRole('status').length).toBe(1);
    expect(screen.getByText('Sua assinatura está suspensa.')).toBeTruthy();
  });

  it('renders nothing when there is no active condition', () => {
    const { container } = render(<GlobalBannerRegion surface="portal" conditions={[]} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('AC-2 — the declared condition set, each with its next action', () => {
  it('every declared condition type has a message and (where applicable) an action', () => {
    for (const type of GLOBAL_CONDITION_TYPES) {
      expect(conditionReason(type).length).toBeGreaterThan(0);
    }
  });

  it.each([
    ['subscription_past_due', 'Atualizar pagamento'],
    ['subscription_suspended', 'Resolver pagamento'],
    ['entitlement_exhausted', 'Ver plano'],
    ['consent_revoked', 'Revisar consentimento'],
  ] as const)('%s renders its next action', (type, actionLabel) => {
    render(<GlobalBannerRegion surface="portal" conditions={[{ type, onAction: () => {} }]} />);
    expect(screen.getByRole('button', { name: actionLabel })).toBeTruthy();
  });
});

describe('AC-3 — a blocking condition\'s reason is the single source for the paired action', () => {
  it('conditionReason is the same string the banner renders', () => {
    render(<GlobalBannerRegion surface="portal" conditions={[{ type: 'consent_revoked', onAction: () => {} }]} />);
    expect(screen.getByText(conditionReason('consent_revoked'))).toBeTruthy();
  });

  it('isConditionBlocking identifies which conditions must also disable their action', () => {
    expect(isConditionBlocking('subscription_suspended')).toBe(true);
    expect(isConditionBlocking('consent_revoked')).toBe(true);
    expect(isConditionBlocking('entitlement_exhausted')).toBe(true);
    expect(isConditionBlocking('twin_not_active')).toBe(false);
  });
});

describe('AC-4 — PD-01: provider degradation is never shown in the Portal', () => {
  it('EX-P20-17 — a provider condition is filtered out for the Portal surface', () => {
    const conditions: GlobalCondition[] = [{ type: 'provider_unavailable' }];
    expect(visibleConditions('portal', conditions)).toEqual([]);
  });

  it('EX-P20-17 — no provider banner renders on a Portal route even if supplied', () => {
    render(<GlobalBannerRegion surface="portal" conditions={[{ type: 'provider_unavailable' }, { type: 'provider_degraded' }]} />);
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a provider condition is visible on Studio and Control', () => {
    expect(visibleConditions('studio', [{ type: 'provider_degraded' }])).toHaveLength(1);
    expect(visibleConditions('control', [{ type: 'provider_unavailable' }])).toHaveLength(1);
  });
});

describe('AC-5 — dismissibility: informational only, never blocking', () => {
  it('EX-P20-16 — a blocking condition (subscription suspended) is not dismissible', () => {
    const onDismiss = vi.fn();
    render(<GlobalBannerRegion surface="portal" conditions={[{ type: 'subscription_suspended', onAction: () => {} }]} onDismiss={onDismiss} />);
    expect(screen.queryByRole('button', { name: 'Dispensar' })).toBeNull();
  });

  it('an informational condition (twin not active) is dismissible', () => {
    render(<GlobalBannerRegion surface="portal" conditions={[{ type: 'twin_not_active' }]} onDismiss={() => {}} />);
    expect(screen.getByRole('button', { name: 'Dispensar' })).toBeTruthy();
  });

  it('the banner is announced (role alert for blocking, status for informational)', () => {
    const { rerender } = render(<GlobalBannerRegion surface="portal" conditions={[{ type: 'subscription_suspended', onAction: () => {} }]} />);
    expect(screen.getByRole('alert')).toBeTruthy();

    rerender(<GlobalBannerRegion surface="portal" conditions={[{ type: 'twin_not_active' }]} />);
    expect(screen.getByRole('status')).toBeTruthy();
  });
});
