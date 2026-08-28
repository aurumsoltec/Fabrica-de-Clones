/**
 * P3.07 verification gate — "FF-17 green on the clean tree and red on a
 * seeded unguarded route."
 *
 * Every case seeds one concrete violation into a throwaway repository and
 * asserts FF-17 turns red for that specific reason — a check that has never
 * been observed failing is not a check (mirrors test/architecture/ff-04.test.mjs).
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';
import {
  analyzeApiRoutes,
  analyzeWebRoutes,
  analyzeWebPages,
  buildManifest,
  parseGuardSpec,
} from '../../scripts/fitness/lib/route-manifest.mjs';

const REPO_ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

function seedApiTree(files) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff17-api-'));
  temporary.push(root);
  const base = join(root, 'apps', 'api', 'src');
  for (const [rel, contents] of Object.entries(files)) {
    const path = join(base, rel);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, contents);
  }
  return root;
}

function seedWebTree(files) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff17-web-'));
  temporary.push(root);
  const base = join(root, 'apps', 'web', 'src', 'app');
  for (const [rel, contents] of Object.entries(files)) {
    const path = join(base, rel);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, contents);
  }
  return root;
}

describe('FF-17 — the real repository (clean tree)', () => {
  it('passes: every real route declares a guard', () => {
    const { violations } = buildManifest(REPO_ROOT);
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  });

  it('the analysis actually found the real identity routes', () => {
    const { routes } = buildManifest(REPO_ROOT);
    const paths = routes.map((r) => `${r.method} ${r.path}`);
    expect(paths).toContain('POST /api/v1/auth/login');
    expect(paths).toContain('POST /api/v1/control/users/:id/roles');
    expect(routes.length).toBeGreaterThanOrEqual(10);
  });
});

describe('FF-17 — EX-P3-02: a seeded route with no guard declaration turns it red, naming the route', () => {
  it('a @Post handler with no @Guard is a violation', () => {
    const root = seedApiTree({
      'modules/rogue/infrastructure/rogue.controller.ts': `
import { Controller, Post } from '@nestjs/common';

@Controller('/api/v1/rogue')
export class RogueController {
  @Post('do-something')
  doSomething() {
    return { ok: true };
  }
}
`,
    });
    const { violations } = analyzeApiRoutes(root);
    expect(violations).toHaveLength(1);
    expect(violations[0].rule).toBe('missing-guard');
    expect(violations[0].message).toContain('POST /api/v1/rogue/do-something');
    expect(violations[0].message).toContain('doSomething');
  });

  it('the same route passes once @Guard is declared', () => {
    const root = seedApiTree({
      'modules/rogue/infrastructure/rogue.controller.ts': `
import { Controller, Post } from '@nestjs/common';
import { publicRoute } from '@vyra/security';
import { Guard } from '../../../common/guards/route-guard.decorator';

@Controller('/api/v1/rogue')
export class RogueController {
  @Post('do-something')
  @Guard(publicRoute())
  doSomething() {
    return { ok: true };
  }
}
`,
    });
    const { violations } = analyzeApiRoutes(root);
    expect(violations).toEqual([]);
  });

  it('one unguarded route among several guarded ones is named precisely, not the whole file', () => {
    const root = seedApiTree({
      'modules/mixed/infrastructure/mixed.controller.ts': `
import { Controller, Get, Post } from '@nestjs/common';
import { publicRoute } from '@vyra/security';
import { Guard } from '../../../common/guards/route-guard.decorator';

@Controller('/api/v1/mixed')
export class MixedController {
  @Get('safe')
  @Guard(publicRoute())
  safe() { return {}; }

  @Post('unsafe')
  unsafe() { return {}; }
}
`,
    });
    const { violations } = analyzeApiRoutes(root);
    expect(violations).toHaveLength(1); // only the unguarded one, not "safe" too
    expect(violations[0].message).toContain('POST /api/v1/mixed/unsafe');
    expect(violations[0].route).toBe('POST /api/v1/mixed/unsafe');
  });

  it('a multi-line @Guard(authenticatedRoute(...)) call is still recognised (not a false positive)', () => {
    const root = seedApiTree({
      'modules/admin/infrastructure/admin.controller.ts': `
import { Controller, Post } from '@nestjs/common';
import { authenticatedRoute } from '@vyra/security';
import { Guard } from '../../../common/guards/route-guard.decorator';

@Controller('/api/v1/control')
export class AdminController {
  @Post('users/:id/roles')
  @Guard(
    authenticatedRoute(['SUPER_ADMIN'], {
      requireMfa: true,
      note: 'multi-line guard body',
    }),
  )
  changeRole() { return {}; }
}
`,
    });
    const { violations, routes } = analyzeApiRoutes(root);
    expect(violations).toEqual([]);
    // requireMfa: true — P23.01/ASM-P23-02 reads this same field.
    expect(routes[0].guard).toEqual({ access: 'authenticated', roles: ['SUPER_ADMIN'], requireMfa: true });
  });
});

describe('FF-17 AC-3 — apps/web route handlers are covered too', () => {
  it('a route.ts with no exported routeGuard is a violation', () => {
    const root = seedWebTree({
      'api/rogue/route.ts': `
export function GET() {
  return new Response('ok');
}
`,
    });
    const { violations } = analyzeWebRoutes(root);
    expect(violations).toHaveLength(1);
    expect(violations[0].rule).toBe('missing-guard');
    expect(violations[0].message).toContain('GET');
  });

  it('the same route passes once routeGuard is exported', () => {
    const root = seedWebTree({
      'api/rogue/route.ts': `
export const routeGuard = { access: 'public' };
export function GET() {
  return new Response('ok');
}
`,
    });
    const { violations } = analyzeWebRoutes(root);
    expect(violations).toEqual([]);
  });

  it('a file with no HTTP-verb export is not treated as a route at all', () => {
    const root = seedWebTree({
      'api/rogue/helpers.ts': `export const helper = () => 1;`,
    });
    const { violations, routes } = analyzeWebRoutes(root);
    expect(violations).toEqual([]);
    expect(routes).toEqual([]);
  });
});

describe('P15.22 AC-1/AC-2 — apps/web rendered pages are covered too', () => {
  it('EX-P15-06: a page.tsx with no exported routeGuard turns FF-17 red, naming the route', () => {
    const root = seedWebTree({
      'portal/rogue/page.tsx': `
export default function RoguePage() {
  return <div>unguarded</div>;
}
`,
    });
    const { violations } = analyzeWebPages(root);
    expect(violations).toHaveLength(1);
    expect(violations[0].rule).toBe('missing-guard');
    expect(violations[0].message).toContain('portal/rogue/page.tsx');
    expect(violations[0].route).toContain('portal/rogue/page.tsx');
  });

  it('the same page passes once routeGuard is exported', () => {
    const root = seedWebTree({
      'portal/rogue/page.tsx': `
export const routeGuard = { access: 'authenticated', roles: ['portal_user'] };
export default function RoguePage() {
  return <div>guarded</div>;
}
`,
    });
    const { violations, routes } = analyzeWebPages(root);
    expect(violations).toEqual([]);
    expect(routes[0].guard).toEqual({ access: 'authenticated', roles: ['portal_user'] });
  });

  it('one unguarded page among several guarded ones is named precisely', () => {
    const root = seedWebTree({
      'portal/safe/page.tsx': `
export const routeGuard = { access: 'public' };
export default function SafePage() { return null; }
`,
      'portal/unsafe/page.tsx': `
export default function UnsafePage() { return null; }
`,
    });
    const { violations } = analyzeWebPages(root);
    expect(violations).toHaveLength(1);
    expect(violations[0].file).toContain('unsafe');
  });

  it('a non-page .tsx file (a component, not a route) is not treated as a route at all', () => {
    const root = seedWebTree({
      'portal/dashboard/widget.tsx': `export function Widget() { return null; }`,
    });
    const { violations, routes } = analyzeWebPages(root);
    expect(violations).toEqual([]);
    expect(routes).toEqual([]);
  });
});

describe('FF-17 — the real repository: every rendered apps/web page is covered', () => {
  it('buildManifest includes PAGE entries alongside API and route.ts entries', () => {
    const { routes } = buildManifest(REPO_ROOT);
    const pageRoutes = routes.filter((r) => r.method === 'PAGE');
    expect(pageRoutes.length).toBeGreaterThanOrEqual(20);
    const files = pageRoutes.map((r) => r.file);
    expect(files.some((f) => f.includes('portal/dashboard/page.tsx'))).toBe(true);
    expect(files.some((f) => f.includes('control/governance/security/page.tsx'))).toBe(true);
    expect(files.some((f) => f.includes('studio/production/qa/page.tsx'))).toBe(true);
  });
});

describe('parseGuardSpec', () => {
  it('parses publicRoute() as public with no role restriction', () => {
    expect(parseGuardSpec("publicRoute('note')")).toEqual({ access: 'public', roles: null });
  });

  it('parses authenticatedRoute(undefined, ...) as any authenticated role', () => {
    expect(parseGuardSpec("authenticatedRoute(undefined, { note: 'x' })")).toEqual({
      access: 'authenticated',
      roles: null,
    });
  });

  it("parses authenticatedRoute(['ADMIN', 'SUPER_ADMIN'], ...) with the role list", () => {
    expect(parseGuardSpec("authenticatedRoute(['ADMIN', 'SUPER_ADMIN'], {})")).toEqual({
      access: 'authenticated',
      roles: ['ADMIN', 'SUPER_ADMIN'],
    });
  });

  it("parses a plain object literal (apps/web convention)", () => {
    expect(parseGuardSpec("{ access: 'public' }")).toEqual({ access: 'public', roles: null });
    expect(parseGuardSpec("{ access: 'authenticated', roles: ['ADMIN'] }")).toEqual({
      access: 'authenticated',
      roles: ['ADMIN'],
    });
  });

  it('reports unknown for an unrecognised expression rather than guessing', () => {
    expect(parseGuardSpec('someCustomThing()')).toEqual({ access: 'unknown', roles: null });
  });
});
