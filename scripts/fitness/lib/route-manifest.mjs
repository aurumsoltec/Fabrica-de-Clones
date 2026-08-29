/**
 * FF-17 — "Every administrative route is authorized server-side" (P3.07).
 *
 * Pure analysis library, mirroring `lib/graph.mjs`'s shape: it takes a
 * repository root and returns a manifest plus violations; it never exits or
 * prints. `ff-17-route-manifest.mjs` is the CI entry point,
 * `test/architecture/ff-17.test.mjs` drives this same library against seeded
 * fixture trees (a route added without a guard must turn it red), and the
 * class 6 authorization-matrix suite (P3.09) consumes `buildManifest`'s
 * output directly rather than hand-listing routes.
 *
 * This reads real `apps/api` controller source and real `apps/web` route
 * handler source — not documentation prose (P3.07's instruction: verify the
 * application's actual structure).
 */

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const HTTP_DECORATORS = new Set(['Get', 'Post', 'Put', 'Patch', 'Delete']);

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    // .tsx too — P15.22's analyzeWebPages needs apps/web's page.tsx files;
    // every existing caller only matches a suffix like '.controller.ts' or
    // 'route.ts', so a .tsx file entering the set is a harmless no-op there.
    else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

/** Text inside the parentheses opened at `openIndex`, balancing nesting (brackets/braces too). */
function balanced(text, openIndex) {
  let depth = 0;
  for (let i = openIndex; i < text.length; i += 1) {
    const c = text[i];
    if ('([{'.includes(c)) depth += 1;
    else if (')]}'.includes(c)) {
      depth -= 1;
      if (depth === 0) return { body: text.slice(openIndex + 1, i), end: i + 1 };
    }
  }
  return null;
}

/** Every `@Identifier(...)` decorator occurrence in `text`, in source order. */
function findDecorators(text) {
  const found = [];
  const re = /@([A-Za-z_$][\w$]*)\s*\(/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const openIndex = m.index + m[0].length - 1;
    const balancedResult = balanced(text, openIndex);
    if (!balancedResult) continue;
    found.push({ name: m[1], args: balancedResult.body, start: m.index, end: balancedResult.end });
  }
  return found;
}

/** Groups decorators that sit directly above one another (only whitespace between) into blocks. */
function groupAdjacent(decorators, text) {
  const blocks = [];
  let current = [];
  for (let i = 0; i < decorators.length; i += 1) {
    const d = decorators[i];
    if (current.length === 0) {
      current.push(d);
      continue;
    }
    const gap = text.slice(current[current.length - 1].end, d.start);
    if (/^\s*$/.test(gap)) {
      current.push(d);
    } else {
      blocks.push(current);
      current = [d];
    }
  }
  if (current.length) blocks.push(current);
  return blocks;
}

/** The class-level `@Controller(...)` base path, as raw argument text (resolved for the known API_BASE_PATH constant). */
function controllerBasePath(text) {
  const decorators = findDecorators(text);
  const controllerDecorator = decorators.find((d) => d.name === 'Controller');
  if (!controllerDecorator) return null;
  return resolvePathLiteral(controllerDecorator.args);
}

/** Resolve a path-shaped argument (string literal or template referencing API_BASE_PATH) to a display string. */
function resolvePathLiteral(raw) {
  const trimmed = raw.trim();
  const templateMatch = /^`\$\{API_BASE_PATH\}(.*)`$/.exec(trimmed);
  if (templateMatch) return `/api/v1${templateMatch[1]}`;
  const stringMatch = /^['"`](.*)['"`]$/.exec(trimmed);
  if (stringMatch) return stringMatch[1];
  if (trimmed === '') return '';
  return trimmed; // unresolved expression — kept verbatim for diagnostics
}

/**
 * Best-effort parse of a guard declaration's argument text — either an
 * `apps/api` `@Guard(publicRoute()/authenticatedRoute(...))` call, or an
 * `apps/web` `export const routeGuard = { access: '...', roles: [...] }`
 * object literal. Both are handled by the same function because the class 6
 * suite (P3.09) must not care which surface a route came from.
 */
export function parseGuardSpec(guardArgsText) {
  const trimmed = guardArgsText.trim();

  if (/^publicRoute\s*\(/.test(trimmed)) return { access: 'public', roles: null };
  const callMatch = /^authenticatedRoute\s*\(\s*(undefined|\[[^\]]*\])/.exec(trimmed);
  if (callMatch) {
    const roles = callMatch[1] === 'undefined' ? null : [...callMatch[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
    // P23.01/ASM-P23-02 — `requireMfa: true` is the real, already-declared
    // per-route flag (`authenticatedRoute`'s options object); exposing it
    // here is what lets Control's sensitive-action set be *derived* from
    // this same static analysis rather than hand-listed a second time
    // (`test/architecture/control-sensitive-actions.test.mjs`). Omitted
    // entirely when absent/false so every existing `{access, roles}`-shaped
    // assertion in ff-17.test.mjs stays unaffected.
    const requireMfa = /requireMfa\s*:\s*true/.test(trimmed);
    return requireMfa ? { access: 'authenticated', roles, requireMfa: true } : { access: 'authenticated', roles };
  }

  // A plain object literal, e.g. `{ access: 'public' }` (apps/web convention
  // — it does not import @vyra/security's helpers).
  const accessMatch = /access:\s*['"](\w+)['"]/.exec(trimmed);
  if (accessMatch) {
    const rolesMatch = /roles:\s*(\[[^\]]*\])/.exec(trimmed);
    const roles = rolesMatch ? [...rolesMatch[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : null;
    return { access: accessMatch[1], roles };
  }

  return { access: 'unknown', roles: null };
}

/**
 * Enumerate every NestJS route handler in `apps/api/src`.
 *
 * A "route" is any method carrying an HTTP-verb decorator
 * (`@Get`/`@Post`/`@Put`/`@Patch`/`@Delete`). AC-2: a route with no `@Guard`
 * decorator in the same block is a violation naming the route.
 */
export function analyzeApiRoutes(root, apiSrcRelative = join('apps', 'api', 'src')) {
  const base = join(root, apiSrcRelative);
  const violations = [];
  const routes = [];

  for (const file of walk(base)) {
    if (!file.endsWith('.controller.ts')) continue;
    const rel = relative(root, file);
    const text = readFileSync(file, 'utf8');
    const basePath = controllerBasePath(text) ?? '';
    const decorators = findDecorators(text);
    const blocks = groupAdjacent(decorators, text);

    for (const block of blocks) {
      const httpDecorator = block.find((d) => HTTP_DECORATORS.has(d.name));
      if (!httpDecorator) continue; // not a route-declaring block

      const guardDecorator = block.find((d) => d.name === 'Guard');
      const methodPath = resolvePathLiteral(httpDecorator.args || "''");
      const path = `${basePath}${methodPath ? `/${methodPath}` : ''}`.replace(/\/{2,}/g, '/');

      const afterBlockEnd = block[block.length - 1].end;
      const signatureMatch = /\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*\(/.exec(
        text.slice(afterBlockEnd, afterBlockEnd + 200),
      );
      const handlerName = signatureMatch ? signatureMatch[1] : '(unknown handler)';

      const route = {
        surface: 'api',
        file: rel,
        method: httpDecorator.name.toUpperCase(),
        path,
        handler: handlerName,
        guard: guardDecorator ? parseGuardSpec(guardDecorator.args) : null,
      };
      routes.push(route);

      if (!guardDecorator) {
        violations.push({
          rule: 'missing-guard',
          surface: 'api',
          file: rel,
          route: `${route.method} ${route.path}`,
          message: `${rel}: ${route.method} ${route.path} (handler "${handlerName}") declares no @Guard — every route must declare an authorization policy (FF-17)`,
        });
      }
    }
  }

  return { routes, violations };
}

/**
 * Enumerate every Next.js App Router route handler in `apps/web/src/app`
 * (P3.07 AC-3 — the check covers `apps/web` server-side routes too).
 *
 * Convention: a route.ts file must `export const routeGuard = ...` (a
 * `RouteGuardSpec`-shaped object, e.g. `publicRoute()`), naming its policy the
 * same way an `apps/api` controller does with `@Guard(...)`.
 */
export function analyzeWebRoutes(root, webSrcRelative = join('apps', 'web', 'src', 'app')) {
  const base = join(root, webSrcRelative);
  const violations = [];
  const routes = [];

  for (const file of walk(base)) {
    if (!file.endsWith('route.ts')) continue;
    const rel = relative(root, file);
    const text = readFileSync(file, 'utf8');

    const methods = [...text.matchAll(/export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\s*\(/g)].map(
      (m) => m[1],
    );
    if (methods.length === 0) continue;

    const hasGuardExport = /export\s+const\s+routeGuard\s*=/.test(text);
    const guardArgsMatch = /export\s+const\s+routeGuard\s*=\s*([\s\S]*?);?\s*(?:\n\s*\n|\n\s*export|\n?$)/.exec(
      text,
    );

    for (const method of methods) {
      routes.push({
        surface: 'web',
        file: rel,
        method,
        path: rel,
        handler: method,
        guard: hasGuardExport && guardArgsMatch ? parseGuardSpec(guardArgsMatch[1]) : null,
      });
      if (!hasGuardExport) {
        violations.push({
          rule: 'missing-guard',
          surface: 'web',
          file: rel,
          route: `${method} ${rel}`,
          message: `${rel}: ${method} declares no exported "routeGuard" — every apps/web route handler must declare an authorization policy (FF-17 AC-3)`,
        });
      }
    }
  }

  return { routes, violations };
}

/**
 * Enumerate every Next.js App Router **rendered page** in `apps/web/src/app`
 * (P15.22 AC-1 — FF-17 must enumerate rendered routes, not only `apps/api`
 * and `apps/web`'s own `route.ts` API handlers; P3.07 AC-3 reserved this).
 *
 * Same convention as `analyzeWebRoutes`: a `page.tsx` file must
 * `export const routeGuard = ...`. Modelled as a synthetic `PAGE` method so
 * the class 6 suite and `buildManifest`'s consumers can treat it uniformly
 * with every other route entry.
 */
export function analyzeWebPages(root, webSrcRelative = join('apps', 'web', 'src', 'app')) {
  const base = join(root, webSrcRelative);
  const violations = [];
  const routes = [];

  for (const file of walk(base)) {
    if (!file.endsWith('page.tsx') && !file.endsWith('page.ts')) continue;
    const rel = relative(root, file);
    const text = readFileSync(file, 'utf8');

    const hasGuardExport = /export\s+const\s+routeGuard\s*=/.test(text);
    const guardArgsMatch = /export\s+const\s+routeGuard\s*=\s*([\s\S]*?);?\s*(?:\n\s*\n|\n\s*export|\n?$)/.exec(
      text,
    );

    routes.push({
      surface: 'web',
      file: rel,
      method: 'PAGE',
      path: rel,
      handler: 'Page',
      guard: hasGuardExport && guardArgsMatch ? parseGuardSpec(guardArgsMatch[1]) : null,
    });
    if (!hasGuardExport) {
      violations.push({
        rule: 'missing-guard',
        surface: 'web',
        file: rel,
        route: `PAGE ${rel}`,
        message: `${rel}: declares no exported "routeGuard" — every apps/web rendered page must declare an authorization policy (P15.22 AC-1)`,
      });
    }
  }

  return { routes, violations };
}

/** The combined machine-readable manifest (P3.07 AC-4) both FF-17 and the class 6 suite consume. */
export function buildManifest(root) {
  const api = analyzeApiRoutes(root);
  const web = analyzeWebRoutes(root);
  const pages = analyzeWebPages(root);
  return {
    routes: [...api.routes, ...web.routes, ...pages.routes],
    violations: [...api.violations, ...web.violations, ...pages.violations],
  };
}
