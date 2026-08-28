/**
 * Portal vocabulary lint — PD-01 / NG3 / epic-P21 AC-4 / AE3 (P21.01).
 *
 * `VYRA_PRODUCT_EXPERIENCE.md`'s founding asymmetry: the client (Portal)
 * never sees the machine, while Studio and Control do. This scans every
 * source file under the Portal route group (`apps/web/src/app/portal`) for
 * rendered text — JSX text nodes and string literals in expression
 * position — and fails on a provider name, model identifier, queue name,
 * job id, retry count, prompt reference or engine term.
 *
 * Deliberately AST-based rather than a whole-file grep: a whole-file scan
 * would also match TypeScript type/field names carried through from API
 * response shapes (e.g. an interface field `engine: string | null`), which
 * are not rendered anywhere and are not the defect this lint exists to
 * catch. Only text a user could actually see is in scope — JSX text,
 * string-literal JSX attribute values, and string literals in expression
 * position (never a TS literal type, never a module specifier).
 *
 * Pure analysis library, mirroring `lib/route-manifest.mjs`'s shape:
 * `scanSourceForBannedVocabulary` is the unit both the CLI entry point and
 * `apps/web/test/portal-vocabulary-lint.test.ts` drive — the test seeds a
 * banned term directly against that function (no fixture files on disk) to
 * prove the lint turns red, per the epic's own gate: "Seeded provider
 * vocabulary -> lint RED."
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, extname, relative } from 'node:path';
import ts from 'typescript';

/** @typedef {{ term: string, pattern: RegExp }} BannedTerm */

/** @type {BannedTerm[]} */
export const BANNED_TERMS = [
  { term: 'HeyGen', pattern: /heygen/i },
  { term: 'ElevenLabs', pattern: /eleven ?labs/i },
  { term: 'OpenAI', pattern: /open ?ai/i },
  { term: 'DeepSeek', pattern: /deep ?seek/i },
  { term: 'model identifier', pattern: /\bmodel[\s_-]?id(entifier)?\b/i },
  { term: 'model reference', pattern: /\bmodel[\s_-]?ref(erence)?\b|\bmodelo\s*:\s*\{/i },
  { term: 'queue', pattern: /\bqueue\b|\bqueued\b/i },
  { term: 'job id', pattern: /\bjob[\s_-]?id\b/i },
  { term: 'retry count', pattern: /\bretry\s*count\b|\bretries\b|\bcontagem de tentativas\b/i },
  { term: 'prompt', pattern: /\bprompt(s)?\b/i },
  { term: 'engine', pattern: /\bengine\b|\bmotor de (gera[çc][ãa]o|renderiza[çc][ãa]o|IA)\b/i },
  { term: 'provider', pattern: /\bprovider\b|\bprovedor(a)? de (IA|gera[çc][ãa]o|v[íi]deo|voz)\b/i },
  { term: 'context snapshot', pattern: /\bcontext[\s_-]?snapshot\b|\binstant[âa]neo de contexto\b/i },
  { term: 'retrieval trace', pattern: /\bretrieval[\s_-]?trace\b/i },
  { term: 'prompt version', pattern: /\bprompt[\s_-]?version\b/i },
];

const PORTAL_ROOT_SEGMENTS = ['apps', 'web', 'src', 'app', 'portal'];

/** Files this lint deliberately does not scan: tests describe banned terms in prose to assert detection. */
function isExcluded(file) {
  return /\.test\.(ts|tsx|mjs)$/.test(file);
}

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (['.ts', '.tsx'].includes(extname(full)) && !isExcluded(full)) out.push(full);
  }
  return out;
}

/**
 * Scans one file's already-read source text for rendered banned vocabulary.
 * `fileName` only needs to end in `.ts`/`.tsx` (used for JSX-mode detection
 * and for the violation's `file` field); it does not need to exist on disk,
 * which is what lets the seeded-term test call this directly with a fixture
 * string.
 *
 * @param {string} fileName
 * @param {string} sourceText
 * @returns {{ file: string, line: number, term: string, text: string }[]}
 */
export function scanSourceForBannedVocabulary(fileName, sourceText) {
  const violations = [];
  const scriptKind = fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, true, scriptKind);

  function check(value, node) {
    for (const { term, pattern } of BANNED_TERMS) {
      if (pattern.test(value)) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
        violations.push({ file: fileName, line: line + 1, term, text: value.trim().slice(0, 120) });
      }
    }
  }

  function visit(node) {
    // Module specifiers ('@vyra/ui', './foo') are import wiring, never rendered text.
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (ts.isJsxText(node)) {
      const text = node.getText(source);
      if (text.trim().length > 0) check(text, node);
    } else if (ts.isStringLiteralLike(node) && !ts.isLiteralTypeNode(node.parent)) {
      // A TS literal-type member ('todo' | 'done') is a type, never rendered
      // as-is; every real copy string is a plain expression-position literal.
      check(node.text, node);
    } else {
      ts.forEachChild(node, visit);
      return;
    }
    ts.forEachChild(node, visit);
  }

  visit(source);
  return violations;
}

/**
 * Scans the whole Portal route group on disk.
 * @param {string} repoRoot
 * @returns {{ file: string, line: number, term: string, text: string }[]}
 */
export function scanPortalVocabulary(repoRoot) {
  const portalRoot = join(repoRoot, ...PORTAL_ROOT_SEGMENTS);
  const violations = [];
  for (const file of walk(portalRoot)) {
    const text = readFileSync(file, 'utf8');
    for (const v of scanSourceForBannedVocabulary(file, text)) {
      violations.push({ ...v, file: relative(repoRoot, v.file) });
    }
  }
  return violations;
}
