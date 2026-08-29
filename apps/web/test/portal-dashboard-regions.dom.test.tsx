/**
 * P21.03 — the dashboard's per-region server components. Each is an async
 * server component; called and awaited directly (the standard pattern for
 * testing an RSC without a full Next.js request), then rendered.
 */
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => [] }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const apiCallMock = vi.fn();
vi.mock('../src/lib/api', () => ({
  apiCall: (...args: unknown[]) => apiCallMock(...args),
  ApiError: class ApiError extends Error {
    problem: { code: string };
    constructor(problem: { code: string }) {
      super(problem.code);
      this.problem = problem;
    }
  },
}));

import { ActionRail } from '../src/app/portal/dashboard/regions/action-rail';
import { ConsumptionMeter } from '../src/app/portal/dashboard/regions/consumption-meter';

describe('P21.03 AC-1/AC-2 — the action rail is absent (not empty) when nothing is pending, and only its review items are lime', () => {
  it('renders nothing when there are no SCRIPT_REVIEW/VIDEO_REVIEW/FAILED/BLOCKED items', async () => {
    apiCallMock.mockResolvedValueOnce({ body: { data: [] } });
    const { container } = render(await ActionRail());
    expect(container.querySelector('.vyra-dashboard-action-rail-list')).toBeNull();
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('renders one action card per review item, each carrying the active/lime status tone', async () => {
    apiCallMock.mockResolvedValueOnce({
      body: {
        data: [
          { id: 'a', state: 'SCRIPT_REVIEW', blockedReasonCode: null, updatedAt: new Date().toISOString() },
          { id: 'b', state: 'VIDEO_REVIEW', blockedReasonCode: null, updatedAt: new Date().toISOString() },
          { id: 'c', state: 'RENDERING', blockedReasonCode: null, updatedAt: new Date().toISOString() },
        ],
      },
    });
    const { container } = render(await ActionRail());
    const items = container.querySelectorAll('.vyra-dashboard-action-rail-list li');
    expect(items).toHaveLength(2);
    const toneEls = container.querySelectorAll('[data-tone="active"]');
    expect(toneEls.length).toBe(2);
  });

  it('AC-5 — a FAILED item raises the danger banner above the rail, naming the count', async () => {
    apiCallMock.mockResolvedValueOnce({
      body: {
        data: [{ id: 'x', state: 'FAILED', blockedReasonCode: null, updatedAt: new Date().toISOString() }],
      },
    });
    render(await ActionRail());
    expect(screen.getByText(/1 item\(ns\) precisam da sua atenção/)).toBeInTheDocument();
  });
});

describe('P21.03 AC-4 — the consumption meter distinguishes the threshold states', () => {
  it('renders the exhausted message when remainingSeconds is zero', async () => {
    apiCallMock.mockResolvedValueOnce({
      body: { cycleId: 'c1', entitlementSeconds: 1000, remainingSeconds: 0 },
    });
    render(await ConsumptionMeter());
    expect(screen.getByText(/capacidade do plano para este período foi utilizada/)).toBeInTheDocument();
  });

  it('renders the healthy message when comfortably under the approaching threshold', async () => {
    apiCallMock.mockResolvedValueOnce({
      body: { cycleId: 'c1', entitlementSeconds: 1000, remainingSeconds: 900 },
    });
    render(await ConsumptionMeter());
    expect(screen.getByText(/consumo está dentro do esperado/)).toBeInTheDocument();
  });

  it('renders the absent-by-design state when there is no active cycle', async () => {
    apiCallMock.mockResolvedValueOnce({
      body: { cycleId: null, entitlementSeconds: null, remainingSeconds: null },
    });
    const { container } = render(await ConsumptionMeter());
    expect(container.querySelector('[data-kind="absent-by-design"]')).toBeInTheDocument();
  });
});
