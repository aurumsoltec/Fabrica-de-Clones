/**
 * P23.06/P23.07 (AE2, FF-11) — the append-only assertion, run against the
 * real composed Control surfaces `apps/web` actually renders (not only the
 * `@vyra/ui` primitives in isolation, which `packages/ui/test/ledger.dom.
 * test.tsx` and `cost.dom.test.tsx` already cover).
 */
import '@testing-library/jest-dom/vitest';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { assertNoEditOrDeleteAffordance, MfaReassertionProvider, type ProviderCostEntry } from '@vyra/ui';

// See apps/web/test/middleware-authorization-matrix.test.ts's comment:
// 'server-only' always throws outside Next's own bundler resolution.
vi.mock('server-only', () => ({}));
import { CostGrid } from '../src/app/control/commercial/costs/cost-grid';
import { LedgerGrid } from '../src/app/control/commercial/usage/ledger-grid';

const COST_ENTRIES: ProviderCostEntry[] = [
  { id: 'c-1', tenantId: 't-1', provider: 'heygen', costType: 'video_render', amountMicros: '1000000', currency: 'USD', source: 'provider_api', costUnavailableReason: null, recordedAt: '2026-01-01T00:00:00Z' },
];

describe('the real cost grid has no edit/delete affordance', () => {
  it('passes the append-only assertion', () => {
    const { container } = render(<CostGrid entries={COST_ENTRIES} />);
    expect(() => assertNoEditOrDeleteAffordance(container)).not.toThrow();
  });
});

describe('the real usage ledger grid has no edit/delete affordance', () => {
  it('passes the append-only assertion, including its Record adjustment control', () => {
    const { container } = render(
      <MfaReassertionProvider>
        <LedgerGrid entries={[]} entitlementSeconds={1000} tenantId="t-1" cycleId="cycle-1" actorLabel="ana@vyra.test" />
      </MfaReassertionProvider>,
    );
    expect(() => assertNoEditOrDeleteAffordance(container)).not.toThrow();
  });
});
