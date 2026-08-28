import { describe, it, expect } from 'vitest';
import { HtmlParseError, parseHtml } from './html';

describe('parseHtml', () => {
  it('strips tags and keeps text', () => {
    const html = '<html><body><h1>Title</h1><p>Some content here.</p></body></html>';
    expect(parseHtml(Buffer.from(html)).text).toBe('Title Some content here.');
  });

  it('never retains script or style bodies (knowledge-engine.md §5 no active content)', () => {
    const html =
      '<html><head><style>.x{color:red}</style></head><body><script>alert(document.cookie)</script><p>Visible text</p></body></html>';
    const { text } = parseHtml(Buffer.from(html));
    expect(text).toBe('Visible text');
    expect(text).not.toContain('alert');
    expect(text).not.toContain('color:red');
  });

  it('decodes common entities', () => {
    const html = '<p>Tom &amp; Jerry &lt;3 &quot;friends&quot;</p>';
    expect(parseHtml(Buffer.from(html)).text).toBe('Tom & Jerry <3 "friends"');
  });

  it('fails when nothing readable remains', () => {
    try {
      parseHtml(Buffer.from('<script>1</script><style>2</style>'));
      expect.unreachable();
    } catch (error) {
      expect((error as HtmlParseError).reason).toBe('malformed_input');
    }
  });
});
