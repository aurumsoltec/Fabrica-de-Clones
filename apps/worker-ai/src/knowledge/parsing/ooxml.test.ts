import { deflateRawSync } from 'node:zlib';
import { describe, it, expect } from 'vitest';
import { OoxmlParseError, parseOoxml } from './ooxml';

/** Build a minimal, real (inflatable) zip with the given named entries, deflate-compressed. */
function buildZip(entries: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const data = Buffer.from(entry.content, 'utf8');
    const compressed = deflateRawSync(data);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(8, 8); // deflate
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    const localEntry = Buffer.concat([localHeader, nameBuf, compressed]);
    localParts.push(localEntry);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(Buffer.concat([centralHeader, nameBuf]));

    offset += localEntry.length;
  }

  const localSection = Buffer.concat(localParts);
  const centralSection = Buffer.concat(centralParts);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSection.length, 12);
  eocd.writeUInt32LE(localSection.length, 16);

  return Buffer.concat([localSection, centralSection, eocd]);
}

describe('parseOoxml — document (Word)', () => {
  it('extracts w:t runs from word/document.xml', () => {
    const xml =
      '<w:document><w:body><w:p><w:r><w:t>Hello</w:t></w:r><w:r><w:t xml:space="preserve"> world</w:t></w:r></w:p></w:body></w:document>';
    const zip = buildZip([{ name: 'word/document.xml', content: xml }]);
    expect(parseOoxml(zip, 'document').text).toBe('Hello world');
  });

  it('decodes XML entities', () => {
    const xml = '<w:document><w:t>Tom &amp; Jerry &lt;3</w:t></w:document>';
    const zip = buildZip([{ name: 'word/document.xml', content: xml }]);
    expect(parseOoxml(zip, 'document').text).toBe('Tom & Jerry <3');
  });

  it('fails with malformed_input when there is no document text', () => {
    const zip = buildZip([{ name: 'word/document.xml', content: '<w:document></w:document>' }]);
    try {
      parseOoxml(zip, 'document');
      expect.unreachable();
    } catch (error) {
      expect((error as OoxmlParseError).reason).toBe('malformed_input');
    }
  });
});

describe('parseOoxml — presentation (PowerPoint)', () => {
  it('extracts a:t runs from every slide, in slide order', () => {
    const zip = buildZip([
      { name: 'ppt/slides/slide2.xml', content: '<p:sld><a:t>second</a:t></p:sld>' },
      { name: 'ppt/slides/slide1.xml', content: '<p:sld><a:t>first</a:t></p:sld>' },
      { name: 'ppt/slides/slide10.xml', content: '<p:sld><a:t>tenth</a:t></p:sld>' },
    ]);
    expect(parseOoxml(zip, 'presentation').text).toBe('first second tenth');
  });
});
