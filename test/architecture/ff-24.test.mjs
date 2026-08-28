/**
 * P7.08 verification gate — "FF-24 green on the clean tree and red on each
 * seeded omission."
 *
 * Every case below seeds one concrete violation into a throwaway `apps/api/src`
 * tree and asserts FF-24 turns red for that specific reason, naming the route
 * (EX-P7-03). A check that has never been observed failing is not a check.
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { checkWebhookRouteStructure } from '../../scripts/fitness/lib/webhook-route-structure.mjs';

const REPO_ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

const MANIFEST = `
export const WEBHOOK_ROUTES = [
  { path: '/webhooks/:provider', controllerFile: 'webhooks/webhooks.controller.ts' },
];
`;

/** Build a throwaway apps/api/src tree with the given controller source. */
function seedApiSrc(controllerSource, { manifest = MANIFEST, omitController = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff24-'));
  temporary.push(root);
  mkdirSync(join(root, 'webhooks'), { recursive: true });
  writeFileSync(join(root, 'webhooks', 'webhooks.manifest.ts'), manifest);
  if (!omitController) {
    writeFileSync(join(root, 'webhooks', 'webhooks.controller.ts'), controllerSource);
  }
  return root;
}

const GOOD_CONTROLLER = `
export class WebhooksController {
  async receive() {
    const verified = await this.verifier.verify({ provider, rawBody, headers });
    if (!verified) throw new Error('rejected');
    await recordWebhookEvent(tx, { provider, providerEventId, signatureVerified: true, payload: body });
  }
}
`;

describe('FF-24 is green on the real apps/api tree', () => {
  it('reports no violation against the committed webhook module', () => {
    const violations = checkWebhookRouteStructure(join(REPO_ROOT, 'apps', 'api', 'src'));
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  });
});

describe('a clean seeded tree is also green (fixture sanity)', () => {
  it('the GOOD_CONTROLLER fixture itself passes', () => {
    const root = seedApiSrc(GOOD_CONTROLLER);
    expect(checkWebhookRouteStructure(root)).toEqual([]);
  });
});

describe('AC-1 / EX-P7-03 — a route lacking signature verification fails FF-24, naming the route', () => {
  it('turns red when .verify( is absent', () => {
    const noVerify = `
export class WebhooksController {
  async receive() {
    await recordWebhookEvent(tx, { provider, providerEventId, signatureVerified: true, payload: body });
  }
}
`;
    const root = seedApiSrc(noVerify);
    const violations = checkWebhookRouteStructure(root);
    const rules = violations.map((v) => v.rule);
    expect(rules).toContain('missing-signature-verification');
    const found = violations.find((v) => v.rule === 'missing-signature-verification');
    expect(found.route).toBe('/webhooks/:provider');
  });
});

describe('AC-2 — a route lacking provider_event_id dedup fails FF-24', () => {
  it('turns red when recordWebhookEvent( is absent', () => {
    const noDedup = `
export class WebhooksController {
  async receive() {
    const verified = await this.verifier.verify({ provider, rawBody, headers });
    if (!verified) throw new Error('rejected');
  }
}
`;
    const root = seedApiSrc(noDedup);
    const violations = checkWebhookRouteStructure(root);
    expect(violations.map((v) => v.rule)).toContain('missing-provider-event-id-dedup');
  });
});

describe('a route that persists before verifying is also caught', () => {
  it('turns red when recordWebhookEvent precedes .verify(', () => {
    const wrongOrder = `
export class WebhooksController {
  async receive() {
    await recordWebhookEvent(tx, { provider, providerEventId, signatureVerified: true, payload: body });
    const verified = await this.verifier.verify({ provider, rawBody, headers });
  }
}
`;
    const root = seedApiSrc(wrongOrder);
    expect(checkWebhookRouteStructure(root).map((v) => v.rule)).toContain('verification-not-first');
  });
});

describe('a route manifested with no controller file fails, naming the route', () => {
  it('turns red with controller-file-missing', () => {
    const root = seedApiSrc(GOOD_CONTROLLER, { omitController: true });
    const violations = checkWebhookRouteStructure(root);
    expect(violations.map((v) => v.rule)).toContain('controller-file-missing');
    expect(violations[0].route).toBe('/webhooks/:provider');
  });
});

describe('a missing manifest fails outright', () => {
  it('turns red with no-manifest', () => {
    const root = mkdtempSync(join(tmpdir(), 'vyra-ff24-nomanifest-'));
    temporary.push(root);
    const violations = checkWebhookRouteStructure(root);
    expect(violations.map((v) => v.rule)).toEqual(['no-manifest']);
  });

  it('an empty manifest also fails outright', () => {
    const root = seedApiSrc(GOOD_CONTROLLER, { manifest: 'export const WEBHOOK_ROUTES = [];' });
    const violations = checkWebhookRouteStructure(root);
    expect(violations.map((v) => v.rule)).toContain('no-manifest');
  });
});
