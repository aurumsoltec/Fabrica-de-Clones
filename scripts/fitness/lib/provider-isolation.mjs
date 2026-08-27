/**
 * FF-02, FF-03 and FF-13 — provider isolation and limits (P4.07, P4.08).
 *
 * FF-02: "No domain or application layer imports a provider SDK."
 * FF-03: "Domain never references provider-specific types."
 * FF-13: "Provider limits are configuration, not constants."
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** Vendor names whose types must never reach a domain or application layer. */
export const VENDOR_TERMS = [
  'HeyGen', 'heygen',
  'ElevenLabs', 'elevenlabs',
  'DeepSeek', 'deepseek',
  'OpenAI',
  'TikTok', 'tiktok',
  'x-api-key',
];

/** FF-13 — identifiers that must resolve from configuration, never a literal. */
export const LIMIT_IDENTIFIERS =
  /\b(maxConcurrency|rateLimit|requestsPerSecond|retryBudget|maxAttempts|timeoutMs|requestTimeoutMs|failureThreshold|cooldownMs|pageSize)\b/;

/** The single sanctioned home for provider limit values. */
export const LIMITS_CONFIG_PATH = 'packages/providers/src/limits.ts';

const SOURCE = /\.(tsx?|mts|cts)$/;
const SKIP = new Set(['node_modules', 'dist', '.next', 'coverage', '.git']);

function walk(dir, out = []) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (SOURCE.test(entry.name)) out.push(full);
  }
  return out;
}

const normalise = (p) => p.split(sep).join('/');
const stripComments = (s) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

/**
 * AC-3 — provider SDK package names are read from the dependency manifests,
 * not from a hand-written list that goes stale the moment an SDK is added.
 *
 * A dependency of `packages/providers` that is not a workspace package and not
 * a known-neutral utility is, by definition of §2.2, a provider SDK.
 */
export function providerSdkPackages(root) {
  const NEUTRAL = new Set(['zod']);
  const manifestPath = join(root, 'packages/providers/package.json');
  if (!existsSync(manifestPath)) return [];
  const pkg = JSON.parse(readFileSync(manifestPath, 'utf8'));
  return Object.keys(pkg.dependencies ?? {}).filter(
    (name) => !name.startsWith('@vyra/') && !NEUTRAL.has(name),
  );
}

/** Layers FF-02/FF-03 police: any domain/ or application/ directory. */
const isDomainOrApplication = (rel) =>
  /(^|\/)(domain|application)\//.test(rel) && rel.startsWith('apps/api/src/modules/');
const isDomainLayer = (rel) =>
  /(^|\/)domain\//.test(rel) && rel.startsWith('apps/api/src/modules/');

/**
 * @returns {{rule:string,file:string,line:number,value:string,message:string}[]}
 */
export function analyzeProviderIsolation(root, areas = ['apps', 'packages']) {
  const violations = [];
  const sdks = providerSdkPackages(root);

  for (const area of areas) {
    for (const file of walk(join(root, area))) {
      const rel = normalise(relative(root, file));
      const raw = readFileSync(file, 'utf8');
      const code = stripComments(raw);
      const lines = code.split('\n');

      lines.forEach((line, index) => {
        const lineNo = index + 1;

        // ── FF-02 — a domain or application file importing a provider SDK ──
        if (isDomainOrApplication(rel)) {
          for (const sdk of sdks) {
            if (new RegExp(`from\\s+['"]${sdk.replace(/[/\\^$*+?.()|[\]{}]/g, '\\$&')}`).test(line)) {
              violations.push({
                rule: 'ff-02-sdk-import',
                file: rel, line: lineNo, value: sdk,
                message: `${rel}:${lineNo} imports provider SDK "${sdk}" from a domain/application layer`,
              });
            }
          }
          if (/from\s+['"]@vyra\/providers\/.*adapters/.test(line)) {
            violations.push({
              rule: 'ff-03-adapter-import',
              file: rel, line: lineNo, value: '@vyra/providers adapters',
              message: `${rel}:${lineNo} imports a provider adapter outside packages/providers`,
            });
          }
        }

        // ── FF-03 — a domain type naming a vendor ──────────────────────────
        if (isDomainLayer(rel)) {
          for (const term of VENDOR_TERMS) {
            if (line.includes(term)) {
              violations.push({
                rule: 'ff-03-vendor-reference',
                file: rel, line: lineNo, value: term,
                message: `${rel}:${lineNo} references vendor-specific "${term}" from a domain layer`,
              });
            }
          }
        }

        // ── FF-13 — a provider limit as a numeric literal ──────────────────
        // Production code only. A test that asserts `maxConcurrency: 0` is
        // rejected is exercising the configuration schema, not hard-coding a
        // provider limit — FF-13 targets values the runtime would actually use.
        const isProviderRuntime =
          rel.startsWith('packages/providers/src/') &&
          normalise(rel) !== LIMITS_CONFIG_PATH;
        if (isProviderRuntime) {
          // `maxAttempts: 3` or `const timeoutMs = 5000`
          const assignment = line.match(
            /\b(maxConcurrency|rateLimit|requestsPerSecond|retryBudget|maxAttempts|timeoutMs|requestTimeoutMs|failureThreshold|cooldownMs|pageSize)\b\s*[:=]\s*(\d[\d_]*)/,
          );
          if (assignment) {
            violations.push({
              rule: 'ff-13-hardcoded-limit',
              file: rel, line: lineNo, value: `${assignment[1]}=${assignment[2]}`,
              message:
                `${rel}:${lineNo} hard-codes provider limit ${assignment[1]}=${assignment[2]} — ` +
                `limits are configuration per provider per environment (FF-13)`,
            });
          }
        }
      });
    }
  }

  return violations;
}
