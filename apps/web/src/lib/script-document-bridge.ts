/**
 * P22.02 — a bridge between `script.body` (a plain-text column, per
 * `database-schema.md` §3.4, populated by T04/T07's own AI generation
 * pipeline) and the `P19.07` editor's schema-constrained VYRA document
 * (`hook (section|direction|broll)* cta?`, `hook` capped at
 * `HOOK_MAX_CHARS`).
 *
 * **Disclosed limitation**: no epic before P22 ever gave `script.body`
 * structure, so there is no real hook/section/direction/broll boundary to
 * recover from an existing script — `toVyraDocument` draws one
 * heuristically (first sentence, or line, becomes the hook; the remainder
 * becomes one section) rather than inventing a false structural fact
 * presented as ground truth. `toPlainText` flattens back the same way
 * `script.body` has always been read (plain concatenated text), which is
 * also why a `direction`/`broll`/`term` mark an operator adds mid-session
 * is not distinguishable from spoken text after a reload — persisting that
 * distinction needs a real structural migration of `script.body`, out of
 * this story's "no new API resource beyond ADR-0037's thin edit" bound.
 */

const HOOK_MAX_CHARS = 240;

interface VyraTextNode {
  type: 'text';
  text: string;
}
interface VyraBlockNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: VyraTextNode[];
}
interface VyraDocument {
  type: 'doc';
  content: VyraBlockNode[];
}

function splitHookAndRest(text: string): { hook: string; rest: string } {
  const trimmed = text.trim();
  if (!trimmed) return { hook: '', rest: '' };
  const sentenceEnd = trimmed.search(/[.!?]\s/);
  const lineEnd = trimmed.indexOf('\n');
  const candidates = [sentenceEnd + 1, lineEnd].filter((n) => n > 0);
  const splitAt = Math.min(candidates.length > 0 ? Math.min(...candidates) : trimmed.length, HOOK_MAX_CHARS, trimmed.length);
  return { hook: trimmed.slice(0, splitAt).trim(), rest: trimmed.slice(splitAt).trim() };
}

/** Plain text -> a minimal, schema-valid VYRA document (see the module doc comment's disclosed heuristic). */
export function toVyraDocument(plainText: string): VyraDocument {
  const { hook, rest } = splitHookAndRest(plainText);
  const content: VyraBlockNode[] = [{ type: 'hook', content: hook ? [{ type: 'text', text: hook }] : [] }];
  if (rest) {
    content.push({
      type: 'section',
      attrs: { title: '' },
      content: [{ type: 'paragraph', content: [{ type: 'text', text: rest }] }] as unknown as VyraTextNode[],
    });
  }
  return { type: 'doc', content };
}

function extractText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const n = node as { text?: string; content?: unknown[] };
  if (typeof n.text === 'string') return n.text;
  if (Array.isArray(n.content)) return n.content.map(extractText).join('');
  return '';
}

/** The editor's live JSON document -> the flat plain text `script.body` has always stored. */
export function toPlainText(document: unknown): string {
  const doc = document as { content?: unknown[] };
  if (!Array.isArray(doc.content)) return '';
  return doc.content.map(extractText).filter(Boolean).join('\n\n');
}
