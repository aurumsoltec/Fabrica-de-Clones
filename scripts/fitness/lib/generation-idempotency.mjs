/**
 * FF-28 — "every generation is idempotent" (P7.09).
 *
 * `architecture.md` §7 fixes two generation idempotency surfaces
 * (`voice-synthesis`, `video-render`). This enumerates
 * `packages/contracts/src/generation/generation-paths.ts`'s `GENERATION_PATHS`
 * registry: every declared path must name one of them (AC-2 — an ad hoc
 * string is not a declared key). No real generation path exists until P11
 * ("Actual generation paths... arrive in P11" — the story's own scope), so
 * this is empty and green on the real tree; `test/architecture/ff-28.test.mjs`
 * proves the check red against seeded fixture registries (EX-P7-09a).
 */
import { readFileSync, existsSync } from 'node:fs';

const CLOSED_SURFACES = ['voice-synthesis', 'video-render'];

/** Parse `GENERATION_PATHS` entries out of the registry source without executing it. */
function parseRegistry(source) {
  const entries = [];
  const objectPattern = /\{\s*name:\s*'([^']*)'\s*,\s*idempotencySurface:\s*'([^']*)'\s*\}/g;
  let match;
  while ((match = objectPattern.exec(source)) !== null) {
    entries.push({ name: match[1], idempotencySurface: match[2] });
  }
  return entries;
}

/**
 * `registryFile` is `packages/contracts/src/generation/generation-paths.ts`
 * in production; tests point it at a seeded fixture file.
 */
export function checkGenerationIdempotency(registryFile) {
  if (!existsSync(registryFile)) {
    return [{ rule: 'no-registry', message: `no generation-path registry found at ${registryFile}` }];
  }

  const entries = parseRegistry(readFileSync(registryFile, 'utf8'));
  const violations = [];

  for (const entry of entries) {
    const name = entry.name || '(unnamed generation path)';

    // AC-1 — no declared idempotency key.
    if (!entry.idempotencySurface) {
      violations.push({
        rule: 'missing-idempotency-key',
        path: name,
        message: `generation path "${name}" declares no idempotencySurface`,
      });
      continue;
    }

    // AC-2 — the key must be one of the enforced, closed surfaces, not an ad
    // hoc string.
    if (!CLOSED_SURFACES.includes(entry.idempotencySurface)) {
      violations.push({
        rule: 'ad-hoc-idempotency-key',
        path: name,
        message: `generation path "${name}" declares idempotencySurface "${entry.idempotencySurface}", which is not one of the architecture.md §7 surfaces enforced by a real unique index (${CLOSED_SURFACES.join(', ')})`,
      });
    }
  }

  return violations;
}
