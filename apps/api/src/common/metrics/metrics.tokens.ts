/**
 * Injection token for the per-environment CloudWatch metric namespace
 * (P16.01, P17.12 AC-2). A token rather than a constructor string, matching
 * `health.tokens.ts`'s `COMMIT_SHA` — Nest instantiates middleware itself, so
 * a plain string parameter has nothing to resolve against.
 */
export const METRIC_NAMESPACE = Symbol('METRIC_NAMESPACE');
