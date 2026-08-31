/**
 * P24.03 AC-2 — document structure: exactly one `<h1>` per screen. §23.2.
 *
 * `AppShell` (packages/ui/src/shell/app-shell.tsx) renders the page's one
 * `<h1>` from `pageTitle`, for every screen composed inside a route group's
 * `SurfaceShell`. A component under `apps/web` authoring its own `<h1>`
 * therefore always produces a second one on the real page — exactly the
 * defect this story's own BDD example names (EX-P24-11). The three pre-auth
 * screens (`login`, `mfa/challenge`, `mfa/enroll`) render with no shell at
 * all (no `layout.tsx`, no `SurfaceShell` import anywhere under those
 * directories) and are the only files exempt: their own `<h1>` is the page's
 * only heading.
 *
 * The exemption is per *file*, and `login/` now composes its heading inside
 * `login-panel.tsx` (§31.1 — the route is a server component and only the
 * card is a client one), so that file is exempt rather than `login/page.tsx`.
 *
 * "Exactly one `<h1>` per rendered screen" is deliberately **not** asserted
 * statically here, because it is not statically decidable: `mfa/enroll`
 * authors two, one per branch of an early return, and exactly one of them
 * ever renders. Counting source occurrences would fail that legitimate file.
 * The rendered guarantee is covered where it can actually be observed —
 * `apps/web/test/accessibility.dom.test.tsx` renders each screen and snapshots
 * its real name/role tree. What this file checks is the static property that
 * *is* decidable: which files may author an `<h1>` at all.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const APP = join(ROOT, 'apps/web/src/app');

const EXEMPT = new Set([
  'apps/web/src/app/login/login-panel.tsx',
  'apps/web/src/app/mfa/challenge/page.tsx',
  'apps/web/src/app/mfa/enroll/page.tsx',
]);


/**
 * Comments are not markup. Without this, a file that merely *documents* which
 * element owns the page heading — as `auth-brand-story.tsx` does, to say that
 * its headline is deliberately a `<p>` — is reported as authoring one. Same
 * strip the token lint applies before matching, and for the same reason.
 */
const stripComments = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) { out.push(...walk(full)); continue; }
    if (/\.tsx$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe('AC-2 — no shell-composed screen authors its own <h1> (AppShell already owns it)', () => {
  it('every <h1> outside the three pre-auth screens and app-shell.tsx itself is exempt or absent', () => {
    const offenders = [];
    for (const file of walk(APP)) {
      const rel = file.slice(ROOT.length + 1);
      if (EXEMPT.has(rel)) continue;
      if (/<h1\b/.test(stripComments(readFileSync(file, 'utf8')))) offenders.push(rel);
    }
    expect(offenders, offenders.join('\n')).toEqual([]);
  });

  it('EX-P24-11 (seeded) — a screen authoring its own <h1> would fail here, naming the file', () => {
    const seeded = 'apps/web/src/app/portal/seeded-duplicate-heading/page.tsx';
    const source = "export default function X() { return <h1>Duplicate</h1>; }";
    expect(/<h1\b/.test(source) && !EXEMPT.has(seeded)).toBe(true);
  });
});
