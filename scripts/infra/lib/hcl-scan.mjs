/**
 * A small, dependency-free HCL resource-block scanner.
 *
 * This is intentionally not a full HCL parser — it extracts `resource "TYPE"
 * "NAME" { ... }` blocks by brace-matching, which is exactly what the P17
 * static policy checks need (scripts/infra/check-*.mjs) and what the seeded
 * fixtures under test/infra/fixtures exist to exercise. A regex-only
 * approach would break on nested braces; this walks the source once,
 * tracking depth.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

/** Recursively list every `.tf` file under `dir`. */
export function findTerraformFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (entry === '.terraform') continue;
      out.push(...findTerraformFiles(full));
    } else if (extname(entry) === '.tf') {
      out.push(full);
    }
  }
  return out;
}

/**
 * Extract every top-level `resource` and `data` block from Terraform source.
 *
 * Returns `{ kind: 'resource'|'data', type, name, body, file }[]`. `body` is
 * the raw text between the block's outer braces (exclusive), so a caller can
 * regex-inspect specific arguments without writing a full HCL evaluator.
 */
export function scanBlocks(source, file = '<memory>') {
  const blocks = [];
  const blockRe = /\b(resource|data)\s+"([A-Za-z0-9_]+)"\s+"([A-Za-z0-9_]+)"\s*\{/g;

  let match;
  while ((match = blockRe.exec(source)) !== null) {
    const [full, kind, type, name] = match;
    const start = match.index + full.length;
    let depth = 1;
    let i = start;
    while (i < source.length && depth > 0) {
      if (source[i] === '{') depth += 1;
      else if (source[i] === '}') depth -= 1;
      i += 1;
    }
    const body = source.slice(start, i - 1);
    blocks.push({ kind, type, name, body, file });
  }
  return blocks;
}

/** Scan every `.tf` file under `dir` and return the combined block list. */
export function scanDirectory(dir) {
  return findTerraformFiles(dir).flatMap((file) => scanBlocks(readFileSync(file, 'utf8'), file));
}
