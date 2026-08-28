/**
 * FF-24 (static half) — "every webhook route verifies signature and dedupes"
 * (P7.08).
 *
 * Pure analysis library, mirroring `lib/provider-isolation.mjs`: it takes a
 * directory and returns violations, never exits or prints. The CLI entry
 * point is `ff-24-webhook-signature-gated.mjs`; `test/architecture/ff-24.test.mjs`
 * drives this same library against seeded fixture trees so the check is
 * proven to go red, not merely to go green.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const VERIFY_CALL = /\.verify\(/;
const DEDUP_CALL = /recordWebhookEvent\(/;

/** Parse `WEBHOOK_ROUTES` out of the manifest source without executing it. */
function parseManifest(source) {
  const entries = [];
  const objectPattern = /\{\s*path:\s*'([^']+)'\s*,\s*controllerFile:\s*'([^']+)'\s*\}/g;
  let match;
  while ((match = objectPattern.exec(source)) !== null) {
    entries.push({ path: match[1], controllerFile: match[2] });
  }
  return entries;
}

/**
 * AC-1 — enumerable webhook routes, and a route lacking signature
 * verification (or lacking it *before* persistence) fails, naming the route.
 *
 * AC-2 — a route not going through the `(provider, provider_event_id)` dedup
 * mechanism (`recordWebhookEvent`) fails, naming the route.
 *
 * `apiSrcDir` is `apps/api/src` in production; tests point it at a seeded
 * fixture tree (EX-P7-03).
 */
export function checkWebhookRouteStructure(apiSrcDir) {
  const violations = [];
  const manifestPath = join(apiSrcDir, 'webhooks', 'webhooks.manifest.ts');

  if (!existsSync(manifestPath)) {
    return [{ rule: 'no-manifest', message: `no webhook route manifest found at ${manifestPath}` }];
  }

  const entries = parseManifest(readFileSync(manifestPath, 'utf8'));
  if (entries.length === 0) {
    violations.push({ rule: 'no-manifest', message: 'webhook route manifest declares no routes' });
  }

  for (const entry of entries) {
    const controllerPath = join(apiSrcDir, entry.controllerFile);
    if (!existsSync(controllerPath)) {
      violations.push({
        rule: 'controller-file-missing',
        route: entry.path,
        message: `route "${entry.path}" names controller file "${entry.controllerFile}", which does not exist`,
      });
      continue;
    }

    const source = readFileSync(controllerPath, 'utf8');
    const verifyMatch = VERIFY_CALL.exec(source);
    const dedupMatch = DEDUP_CALL.exec(source);

    if (!verifyMatch) {
      violations.push({
        rule: 'missing-signature-verification',
        route: entry.path,
        message: `route "${entry.path}" (${entry.controllerFile}) calls no signature verifier`,
      });
    }
    if (!dedupMatch) {
      violations.push({
        rule: 'missing-provider-event-id-dedup',
        route: entry.path,
        message: `route "${entry.path}" (${entry.controllerFile}) does not call recordWebhookEvent — no provider_event_id dedup`,
      });
    }
    if (verifyMatch && dedupMatch && dedupMatch.index < verifyMatch.index) {
      violations.push({
        rule: 'verification-not-first',
        route: entry.path,
        message: `route "${entry.path}" (${entry.controllerFile}) persists before verifying the signature`,
      });
    }
  }

  return violations;
}
