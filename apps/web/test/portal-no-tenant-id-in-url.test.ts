/**
 * P21.01 AC-5 — no client-facing Portal URL carries a `tenantId`
 * (`api-contracts.md` §1: tenancy is always derived server-side from the
 * session, never from a client-supplied identifier — a Portal user has
 * exactly one tenant, so a `tenantId` in the URL bar would be a capability
 * this product deliberately does not offer).
 *
 * Two checks: (1) the canonical route manifest — every declared Portal path
 * — never declares a `tenantId` segment or query key; (2) no rendered
 * `apps/web/src/app/portal` source constructs a browser-facing URL (an
 * `href`, a `router.push`/`redirect` target, or a `URLSearchParams` built
 * for one of those) containing `tenantId`. Server-side `apiCall(...)` calls
 * to `apps/api` are a different, internal channel and are out of scope —
 * this only inspects strings that shape the address bar.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { PORTAL_IA } from '@vyra/ui';

const REPO_ROOT = join(__dirname, '..', '..', '..');
const PORTAL_ROOT = join(REPO_ROOT, 'apps', 'web', 'src', 'app', 'portal');

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (['.ts', '.tsx'].includes(extname(full)) && !entry.includes('.test.')) out.push(full);
  }
  return out;
}

describe('P21.01 AC-5 — the canonical Portal route manifest', () => {
  for (const entry of PORTAL_IA) {
    it(`${entry.id} (${entry.path}) carries no tenantId`, () => {
      expect(entry.path.toLowerCase()).not.toContain('tenantid');
    });
  }
});

describe('P21.01 AC-5 — no Portal source builds a browser-facing URL containing tenantId', () => {
  const files = walk(PORTAL_ROOT);
  // A URL-shaped string literal: starts with '/', or is a template literal
  // whose static parts look like a path — approximated by requiring a '/'
  // before any occurrence of 'tenantId' on the same line, which is enough to
  // separate "a path containing tenantId" from an unrelated identifier.
  const URL_WITH_TENANT_ID = /['"`]\/[^'"`]*tenantid[^'"`]*['"`]/i;

  for (const file of files) {
    it(`${file.replace(REPO_ROOT + '/', '')} has no tenantId in an href/URL string`, () => {
      const text = readFileSync(file, 'utf8');
      const offenders = text
        .split('\n')
        .map((line, i) => ({ line: i + 1, text: line }))
        .filter(({ text: line }) => URL_WITH_TENANT_ID.test(line));
      expect(offenders, JSON.stringify(offenders)).toEqual([]);
    });
  }
});
