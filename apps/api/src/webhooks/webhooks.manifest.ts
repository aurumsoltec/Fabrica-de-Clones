/**
 * Machine-readable webhook route manifest (P7.08, FF-24) — not a comment, so
 * FF-24 and any future provider adapter consume one source instead of two,
 * mirroring the worker `QueueManifest` pattern (P1.09 AC-2).
 *
 * "GIVEN a webhook route added without signature verification, WHEN CI runs,
 *  THEN FF-24 fails naming the route" (P7.08 EX-P7-03): FF-24 enumerates
 * exactly this array — a route that exists but isn't listed here is invisible
 * to the check, so adding a route means adding it here too.
 */
export interface WebhookRouteManifestEntry {
  /** The route path, as declared on the controller. */
  path: string;
  /** Source file implementing it, relative to `apps/api/src`. */
  controllerFile: string;
}

export const WEBHOOK_ROUTES: readonly WebhookRouteManifestEntry[] = [
  { path: '/webhooks/:provider', controllerFile: 'webhooks/webhooks.controller.ts' },
];
