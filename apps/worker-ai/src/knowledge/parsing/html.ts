import type { KnowledgeFailureReason } from '@vyra/contracts';

/**
 * HTML text extraction (P9.02) — for `link`-origin sources whose response is
 * `text/html`. Strips `<script>`/`<style>` bodies entirely (never executed,
 * never even retained as text — `knowledge-engine.md` §5's "no active
 * content" applies to fetched links exactly as to uploaded files) and tags
 * elsewhere, decoding common entities.
 */

export class HtmlParseError extends Error {
  constructor(
    public readonly reason: KnowledgeFailureReason,
    message: string,
  ) {
    super(message);
    this.name = 'HtmlParseError';
  }
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)));
}

export function parseHtml(bytes: Buffer): { text: string } {
  const html = bytes.toString('utf8');
  const withoutScripts = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const withoutTags = withoutScripts.replace(/<[^>]+>/g, ' ');
  const text = decodeHtmlEntities(withoutTags).replace(/\s+/g, ' ').trim();

  if (text.length === 0) {
    throw new HtmlParseError('malformed_input', 'no readable text remained after stripping markup');
  }
  return { text };
}
