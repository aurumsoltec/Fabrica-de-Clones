import type { ProviderErrorClass } from '@vyra/contracts';

/**
 * Mock fixtures (P4.05).
 *
 * Every port has a success fixture and at least one failure fixture per error
 * class (AC-1, AC-2). Fixtures for contracts still gated are marked provisional
 * with the gate named, so a guessed shape is never asserted as if it were known
 * (AC-3, ASM-P4-01).
 */

/** Contracts that are not yet signed off. Named, never silently omitted. */
export const CONTRACT_GATES = {
  'GATE-HG04': 'HeyGen render callback payload shape is unconfirmed',
  'GATE-TT02': 'TikTok publishing response shape is unconfirmed',
  'GATE-MT02': 'Meta metrics payload shape is unconfirmed',
  'GATE-COST01': 'Provider cost reporting shape is unconfirmed',
} as const;
export type ContractGate = keyof typeof CONTRACT_GATES;

export interface FailureFixture {
  /** Stable fixture id, used by the class 4 harness. */
  readonly id: string;
  /** Which taxonomy class this fixture must normalise to. */
  readonly expected: ProviderErrorClass;
  /** Vendor-shaped input the adapter would receive. */
  readonly input: { status?: number; code?: string; retryAfterSeconds?: number };
  /**
   * Set when the underlying contract is gated. The harness skips the
   * assertion and names the gate rather than asserting a guessed shape.
   */
  readonly provisionalGate?: ContractGate;
}

/**
 * One failure fixture per error class.
 *
 * Shared across ports because the taxonomy is shared; a port that needs a
 * vendor-specific case adds to this list rather than inventing its own mapping.
 */
export const FAILURE_FIXTURES: readonly FailureFixture[] = [
  { id: 'timeout', expected: 'timeout', input: { status: 408 } },
  { id: 'rate-limit', expected: 'rate_limit', input: { status: 429, retryAfterSeconds: 1 } },
  { id: 'unavailable', expected: 'unavailable', input: { status: 503 } },
  { id: 'authentication', expected: 'authentication', input: { status: 401 } },
  { id: 'quota', expected: 'quota_exceeded', input: { status: 402 } },
  { id: 'rejected', expected: 'rejected', input: { status: 422 } },
  { id: 'unknown', expected: 'unknown', input: { status: 418 } },
  {
    id: 'heygen-callback-malformed',
    expected: 'rejected',
    input: { status: 400, code: 'CALLBACK_SHAPE' },
    provisionalGate: 'GATE-HG04',
  },
  {
    id: 'tiktok-publish-refused',
    expected: 'rejected',
    input: { status: 400, code: 'PUBLISH_SHAPE' },
    provisionalGate: 'GATE-TT02',
  },
  {
    id: 'meta-metrics-shape',
    expected: 'rejected',
    input: { status: 400, code: 'METRICS_SHAPE' },
    provisionalGate: 'GATE-MT02',
  },
  {
    id: 'cost-report-shape',
    expected: 'rejected',
    input: { status: 400, code: 'COST_SHAPE' },
    provisionalGate: 'GATE-COST01',
  },
];

/**
 * Scenarios a mock can be told to produce.
 *
 * `completed-unretrievable` exists because P11.10 depends on being able to
 * force it (AC-5): the provider finished the work but the asset cannot be
 * fetched, which is the case where a naive retry would bill a second render.
 */
export const MOCK_SCENARIOS = [
  'success',
  'completed-unretrievable',
  ...FAILURE_FIXTURES.map((f) => f.id),
] as const;
export type MockScenario = (typeof MOCK_SCENARIOS)[number];

export const failureFixture = (id: string): FailureFixture | undefined =>
  FAILURE_FIXTURES.find((f) => f.id === id);
