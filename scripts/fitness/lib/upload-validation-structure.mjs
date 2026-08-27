/**
 * FF-26 (static half) — "upload validation is applied on every upload
 * route" (P9.07, P9.10).
 *
 * Mirrors `lib/webhook-route-structure.mjs`'s exact shape for FF-24: a
 * manifest enumerates ingestion entry points, and each one's handler file
 * must call `validateUpload` strictly before it calls into the parser
 * dispatch — a route that parses without validating first is the bypass
 * FF-26 exists to catch.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const VALIDATE_CALL = /\bvalidateUpload\s*\(/;
const PARSE_CALL = /\bparseByKind\s*\(/;

/** Parse `UPLOAD_ROUTES` out of the manifest source without executing it. */
function parseManifest(source) {
  const entries = [];
  const objectPattern = /\{\s*name:\s*'([^']+)'\s*,\s*handlerFile:\s*'([^']+)'\s*\}/g;
  let match;
  while ((match = objectPattern.exec(source)) !== null) {
    entries.push({ name: match[1], handlerFile: match[2] });
  }
  return entries;
}

/**
 * @param {string} knowledgeSrcDir `apps/worker-ai/src/knowledge` in production; a seeded fixture tree in tests.
 */
export function checkUploadValidationStructure(knowledgeSrcDir) {
  const violations = [];
  const manifestPath = join(knowledgeSrcDir, 'upload-routes.manifest.ts');

  if (!existsSync(manifestPath)) {
    return [{ rule: 'no-manifest', message: `no upload route manifest found at ${manifestPath}` }];
  }

  const entries = parseManifest(readFileSync(manifestPath, 'utf8'));
  if (entries.length === 0) {
    violations.push({ rule: 'no-manifest', message: 'upload route manifest declares no routes' });
  }

  for (const entry of entries) {
    const handlerPath = join(knowledgeSrcDir, entry.handlerFile);
    if (!existsSync(handlerPath)) {
      violations.push({
        rule: 'handler-file-missing',
        route: entry.name,
        message: `route "${entry.name}" names handler file "${entry.handlerFile}", which does not exist`,
      });
      continue;
    }

    const source = readFileSync(handlerPath, 'utf8');
    const validateMatch = VALIDATE_CALL.exec(source);
    const parseMatch = PARSE_CALL.exec(source);

    if (!validateMatch) {
      violations.push({
        rule: 'missing-upload-validation',
        route: entry.name,
        message: `route "${entry.name}" (${entry.handlerFile}) calls no upload validator`,
      });
    }
    if (parseMatch && validateMatch && parseMatch.index < validateMatch.index) {
      violations.push({
        rule: 'validation-not-first',
        route: entry.name,
        message: `route "${entry.name}" (${entry.handlerFile}) parses before validating the upload`,
      });
    }
  }

  return violations;
}
