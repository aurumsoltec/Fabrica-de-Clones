import { Extension, Mark, Node, getSchema, mergeAttributes, type Extensions } from '@tiptap/core';
import TiptapDocument from '@tiptap/extension-document';
import TiptapText from '@tiptap/extension-text';
import { Plugin } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';

/**
 * The VYRA-owned document schema — §25.2 (P19.07 AC-1, AC-2, AC-3, AC-4).
 *
 * Six node types, three marks. No font, colour, size, table, image or
 * arbitrary HTML node or mark exists anywhere in this file — that absence
 * **is** AC-2: visual styling is inexpressible because there is no schema
 * member that could express it, not because a filter strips one out later.
 *
 * Cardinality and ordering (`hook` exactly one and first, `cta` at most one
 * and last) are the `doc` node's ProseMirror content expression itself, so
 * the schema — not a post-hoc validator — is what rejects a second `hook`.
 */

export const HOOK_MAX_CHARS = 240;

/** The document's own structural law: hook first, then any mix of section/direction/broll, cta last. */
export const DOC_CONTENT_EXPRESSION = 'hook (section|direction|broll)* cta?';

const INLINE_MARKS = 'emphasis pause term';

const vyraTag = (kind: 'node' | 'mark', name: string) => `[data-vyra-${kind}="${name}"]`;

export const VyraDocument = TiptapDocument.extend({
  content: DOC_CONTENT_EXPRESSION,
});

export const Hook = Node.create({
  name: 'hook',
  content: 'text*',
  marks: INLINE_MARKS,
  parseHTML() { return [{ tag: `div${vyraTag('node', 'hook')}` }]; },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-vyra-node': 'hook' }), 0];
  },
});

export interface SectionAttributes { title: string }

export const SectionNode = Node.create({
  name: 'section',
  content: 'paragraph+',
  addAttributes() {
    return { title: { default: '' } };
  },
  parseHTML() { return [{ tag: `section${vyraTag('node', 'section')}` }]; },
  renderHTML({ HTMLAttributes }) {
    return ['section', mergeAttributes(HTMLAttributes, { 'data-vyra-node': 'section' }), 0];
  },
});

export const Paragraph = Node.create({
  name: 'paragraph',
  content: 'text*',
  marks: INLINE_MARKS,
  parseHTML() { return [{ tag: `p${vyraTag('node', 'paragraph')}` }, { tag: 'p' }]; },
  renderHTML({ HTMLAttributes }) {
    return ['p', mergeAttributes(HTMLAttributes, { 'data-vyra-node': 'paragraph' }), 0];
  },
});

/** §25.2 — non-spoken; excluded from the word count and from voice synthesis (ADR-0013). */
export const Direction = Node.create({
  name: 'direction',
  content: 'text*',
  parseHTML() { return [{ tag: `div${vyraTag('node', 'direction')}` }]; },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-vyra-node': 'direction', 'data-spoken': 'false' }), 0];
  },
});

/** §25.2 — non-spoken; excluded from voice synthesis (ADR-0013). */
export const Broll = Node.create({
  name: 'broll',
  content: 'text*',
  parseHTML() { return [{ tag: `div${vyraTag('node', 'broll')}` }]; },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-vyra-node': 'broll', 'data-spoken': 'false' }), 0];
  },
});

export const Cta = Node.create({
  name: 'cta',
  content: 'text*',
  marks: INLINE_MARKS,
  parseHTML() { return [{ tag: `div${vyraTag('node', 'cta')}` }]; },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-vyra-node': 'cta' }), 0];
  },
});

/** Prosody hint. Not "italic" — a semantic emphasis mark, never a style. */
export const Emphasis = Mark.create({
  name: 'emphasis',
  parseHTML() { return [{ tag: `span${vyraTag('mark', 'emphasis')}` }]; },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-vyra-mark': 'emphasis' }), 0];
  },
});

/** An explicit beat. Carries a duration, never a visual property. */
export const Pause = Mark.create({
  name: 'pause',
  addAttributes() {
    return { seconds: { default: 1 } };
  },
  parseHTML() { return [{ tag: `span${vyraTag('mark', 'pause')}` }]; },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-vyra-mark': 'pause' }), 0];
  },
});

/** Links a span to a knowledge chunk (§25.4 provenance). Data, not styling. */
export const Term = Mark.create({
  name: 'term',
  addAttributes() {
    return { entityId: { default: null }, label: { default: null } };
  },
  parseHTML() { return [{ tag: `span${vyraTag('mark', 'term')}` }]; },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-vyra-mark': 'term' }), 0];
  },
});

/**
 * AC-1 — the hook's <= 240 char limit, enforced at the transaction level
 * (schema-level, not a post-save check): a transaction that would leave the
 * hook over budget is filtered out and never applied.
 */
export function createHookCharLimitExtension(maxChars = HOOK_MAX_CHARS) {
  return Extension.create({
    name: 'hookCharLimit',
    addProseMirrorPlugins() {
      return [
        new Plugin({
          filterTransaction: (tr) => {
            if (!tr.docChanged) return true;
            let overBudget = false;
            tr.doc.descendants((node) => {
              if (node.type.name === 'hook' && node.textContent.length > maxChars) overBudget = true;
              return !overBudget;
            });
            return !overBudget;
          },
        }),
      ];
    },
  });
}

export const SCRIPT_SCHEMA_EXTENSIONS: Extensions = [
  VyraDocument, TiptapText, Hook, SectionNode, Paragraph, Direction, Broll, Cta,
  Emphasis, Pause, Term, createHookCharLimitExtension(),
];

/** The six node names and three mark names §25.2 fixes — for completeness assertions. */
export const SCRIPT_NODE_NAMES = ['hook', 'section', 'paragraph', 'direction', 'broll', 'cta'] as const;
export const SCRIPT_MARK_NAMES = ['emphasis', 'pause', 'term'] as const;

let cachedSchema: ReturnType<typeof getSchema> | null = null;
export function scriptSchema() {
  cachedSchema ??= getSchema(SCRIPT_SCHEMA_EXTENSIONS);
  return cachedSchema;
}

/**
 * AC-1, EX-P19-21 — validate a document against the schema by round-tripping
 * it through ProseMirror's own `Node.fromJSON`, which enforces the `doc`
 * content expression (so two `hook` nodes, a `cta` before a `section`, or a
 * `section` containing anything but `paragraph` all throw here).
 */
export function validateScriptDocument(json: unknown): { valid: true } | { valid: false; message: string } {
  try {
    const node = scriptSchema().nodeFromJSON(json as Record<string, unknown>);
    node.check();
    return { valid: true };
  } catch (error) {
    return { valid: false, message: error instanceof Error ? error.message : String(error) };
  }
}

const NON_SPOKEN_NODE_TYPES: ReadonlySet<string> = new Set(['direction', 'broll']);

/** AC-4 — `direction` and `broll` subtrees are excluded from the spoken word count. */
export function countSpokenWords(doc: PMNode): number {
  let words = 0;
  doc.descendants((node) => {
    if (NON_SPOKEN_NODE_TYPES.has(node.type.name)) return false;
    if (node.isText) words += (node.text ?? '').split(/\s+/).filter(Boolean).length;
    return true;
  });
  return words;
}

export interface SerializedSynthesisNode {
  readonly type: string;
  /** AC-4 — false for `direction`/`broll`, so voice synthesis cannot read them by accident. */
  readonly spoken: boolean;
  readonly text: string;
}

/** AC-4 — the serialised form voice synthesis (P11) consumes; non-spoken nodes are marked, not omitted. */
export function serializeForSynthesis(doc: PMNode): SerializedSynthesisNode[] {
  const out: SerializedSynthesisNode[] = [];
  doc.forEach((node) => {
    out.push({ type: node.type.name, spoken: !NON_SPOKEN_NODE_TYPES.has(node.type.name), text: node.textContent });
  });
  return out;
}
