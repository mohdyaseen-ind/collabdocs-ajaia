import { crc32 } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import {
  ImportValidationError,
  MAX_IMPORT_BYTES,
  parseDocxBufferToDoc,
  parseImportFile,
  parseMarkdownWithWarnings,
  parsePlainTextToDoc,
  sanitizeImportedHtml,
  validateImportFile,
} from '../src/lib/importFile';

/**
 * Minimal uncompressed (STORE) ZIP builder so tests exercise real `mammoth`
 * OOXML parsing end-to-end with zero binary fixtures or mocked internals.
 */
function buildMinimalZip(entries: Array<{ name: string; content: string }>): ArrayBuffer {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const dataBytes = encoder.encode(entry.content);
    const crc = crc32(dataBytes) >>> 0;

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true); // STORE
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);

    localParts.push(local, dataBytes);
    centralParts.push(central);
    offset += local.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const total = offset + centralSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out.buffer;
}

function buildSampleDocxBuffer(): ArrayBuffer {
  return buildMinimalZip([
    {
      name: '[Content_Types].xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        '</Types>',
    },
    {
      name: '_rels/.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
        '</Relationships>',
    },
    {
      name: 'word/document.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        '<w:body>' +
        '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Spec Title</w:t></w:r></w:p>' +
        '<w:p>' +
        '<w:r><w:t xml:space="preserve">Keep </w:t></w:r>' +
        '<w:r><w:rPr><w:b/></w:rPr><w:t>bold</w:t></w:r>' +
        '<w:r><w:t xml:space="preserve"> and </w:t></w:r>' +
        '<w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t>underlined</w:t></w:r>' +
        '<w:r><w:t xml:space="preserve"> text.</w:t></w:r>' +
        '</w:p>' +
        '</w:body></w:document>',
    },
  ]);
}

describe('importFile', () => {
  it('validates supported extensions, empty files, and max size', () => {
    expect(validateImportFile(new File(['hello'], 'notes.txt', { type: 'text/plain' }))).toBe('txt');
    expect(validateImportFile(new File(['# Hi'], 'README.MD', { type: '' }))).toBe('md');
    expect(
      validateImportFile(
        new File([new Uint8Array([1, 2, 3])], 'spec.docx', {
          type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        }),
      ),
    ).toBe('docx');

    expect(() => validateImportFile(new File(['data'], 'deck.pdf'))).toThrow(ImportValidationError);
    expect(() => validateImportFile(new File(['data'], 'legacy.doc'))).toThrow(ImportValidationError);
    expect(() => validateImportFile(new File([], 'empty.txt'))).toThrow(ImportValidationError);

    const oversized = new File([new Uint8Array(MAX_IMPORT_BYTES + 1)], 'huge.txt');
    expect(() => validateImportFile(oversized)).toThrow(/2 MB/);
  });

  it('parses plain text safely into ProseMirror paragraphs and strips null bytes', () => {
    const doc = parsePlainTextToDoc('Line 1\u0000\r\n<script>alert(1)</script>\n\nLine 4');
    expect(doc.type).toBe('doc');
    expect(doc.content).toHaveLength(4);
    expect(doc.content?.[0]).toEqual({
      type: 'paragraph',
      content: [{ type: 'text', text: 'Line 1' }],
    });
    expect(doc.content?.[1]).toEqual({
      type: 'paragraph',
      content: [{ type: 'text', text: '<script>alert(1)</script>' }],
    });
    expect(doc.content?.[2]).toEqual({ type: 'paragraph' });
  });

  it('parses Markdown formatting, remaps H4 to H3, keeps link/table text, and strips XSS', () => {
    const md = [
      '# Roadmap',
      '',
      '#### Subheading four',
      '',
      'Ship **bold**, *italic*, <u>underlined</u>, and visit [Ajaia](https://ajaia.ai).',
      '',
      '| Item | Owner |',
      '| --- | --- |',
      '| Auth | Alice |',
      '',
      '- First item',
      '- Second item',
      '',
      '<script>window.pwned = true</script>',
      '<img src="x" onerror="alert(1)" />',
    ].join('\n');

    const { content: doc, warnings } = parseMarkdownWithWarnings(md);
    const json = JSON.stringify(doc);

    expect(doc.content?.[0]?.type).toBe('heading');
    expect(doc.content?.[0]?.attrs?.level).toBe(1);
    expect(doc.content?.[1]?.type).toBe('heading');
    expect(doc.content?.[1]?.attrs?.level).toBe(3);
    expect(json).toContain('"type":"bold"');
    expect(json).toContain('"type":"italic"');
    expect(json).toContain('"type":"underline"');
    expect(json).toContain('"type":"bulletList"');
    expect(json).toContain('Ajaia');
    expect(json).toContain('Item | Owner');
    expect(json).toContain('Auth | Alice');
    expect(json).not.toContain('https://ajaia.ai');
    expect(json).not.toContain('script');
    expect(json).not.toContain('pwned');
    expect(json).not.toContain('onerror');
    expect(warnings).toHaveLength(2);
  });

  it('strips attributes, aria-*, data-*, and disallowed element contents', () => {
    const dirty =
      '<p class="x" data-secret="1" aria-label="y">Keep <u>this</u></p><style>body{display:none}</style><script>alert(2)</script><iframe src="https://evil.test">fallback</iframe>';
    const clean = sanitizeImportedHtml(dirty);
    expect(clean).toBe('<p>Keep <u>this</u></p>');
  });

  it('parses a real .docx ZIP archive via mammoth and preserves Word underlines', async () => {
    const docxBuffer = buildSampleDocxBuffer();
    const { content } = await parseDocxBufferToDoc(docxBuffer);
    const json = JSON.stringify(content);

    expect(json).toContain('Spec Title');
    expect(json).toContain('"type":"bold"');
    expect(json).toContain('"type":"underline"');
    expect(json).toContain('underlined');
  });

  it('throws a friendly ImportValidationError for corrupt .docx archives', async () => {
    const junk = new TextEncoder().encode('not a real zip archive').buffer;
    await expect(parseDocxBufferToDoc(junk)).rejects.toThrow(ImportValidationError);
  });

  it('strips <svg> and <object> elements including their contents', () => {
    const dirty =
      '<p>Safe</p><svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><text>hidden</text></svg><object data="evil.swf"><param name="x" value="1" />fallback</object>';
    const clean = sanitizeImportedHtml(dirty, { preserveSafeContainers: true });
    expect(clean).toBe('<p>Safe</p>');
  });

  it('parses .txt and .md files end-to-end via parseImportFile and rejects empty files', async () => {
    const txtFile = new File(['First line\nSecond line'], 'my_notes.txt', { type: 'text/plain' });
    const txtResult = await parseImportFile(txtFile);
    expect(txtResult.title).toBe('my notes');
    expect(txtResult.sourceType).toBe('txt');
    expect(txtResult.warnings).toEqual([]);
    expect(txtResult.content.content).toHaveLength(2);

    const mdFile = new File(['# Heading\n\nBody text'], 'design-spec.md', { type: 'text/markdown' });
    const mdResult = await parseImportFile(mdFile);
    expect(mdResult.title).toBe('design spec');
    expect(mdResult.sourceType).toBe('md');
    expect(mdResult.warnings).toEqual([]);
    expect(mdResult.content.content?.[0]?.type).toBe('heading');

    await expect(parseImportFile(new File([], 'empty.txt', { type: 'text/plain' }))).rejects.toThrow(
      ImportValidationError,
    );

    const whitespaceMd = await parseImportFile(new File(['   \n\t  '], 'blank.md', { type: 'text/markdown' }));
    expect(whitespaceMd.content).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
  });

  it('remaps Word Heading 4 to H3 and emits warnings for tables and links in .docx files', async () => {
    const docxWithExtras = buildMinimalZip([
      {
        name: '[Content_Types].xml',
        content:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
          '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
          '</Types>',
      },
      {
        name: '_rels/.rels',
        content:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
          '</Relationships>',
      },
      {
        name: 'word/styles.xml',
        content:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
          '<w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="Heading 4"/></w:style>' +
          '</w:styles>',
      },
      {
        name: 'word/_rels/document.xml.rels',
        content:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com" TargetMode="External"/>' +
          '</Relationships>',
      },
      {
        name: 'word/document.xml',
        content:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
          'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
          '<w:body>' +
          '<w:p><w:pPr><w:pStyle w:val="Heading4"/></w:pPr><w:r><w:t>Subheading Four</w:t></w:r></w:p>' +
          '<w:p><w:hyperlink r:id="rId2"><w:r><w:t>Docs Link</w:t></w:r></w:hyperlink></w:p>' +
          '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Col A</w:t></w:r></w:p></w:tc>' +
          '<w:tc><w:p><w:r><w:t>Col B</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
          '</w:body></w:document>',
      },
    ]);

    const { content, warnings } = await parseDocxBufferToDoc(docxWithExtras);
    const json = JSON.stringify(content);

    expect(content.content?.[0]?.type).toBe('heading');
    expect(content.content?.[0]?.attrs?.level).toBe(3);
    expect(json).toContain('Subheading Four');
    expect(json).toContain('Docs Link');
    expect(json).not.toContain('https://example.com');
    expect(json).toContain('Col A | Col B');
    expect(warnings).toContain('Tables were converted to plain text rows because table blocks are not supported.');
    expect(warnings).toContain('Hyperlink text was kept; link URLs are stripped during import.');
  });

  it('surfaces a reload message instead of corrupt-file error when mammoth chunk loading fails', async () => {
    vi.resetModules();
    vi.doMock('mammoth', () => {
      throw new TypeError('Failed to fetch dynamically imported module: https://example.com/mammoth.js');
    });

    try {
      const freshModule = await import('../src/lib/importFile');
      await expect(freshModule.parseDocxBufferToDoc(new ArrayBuffer(8))).rejects.toThrow(
        /Could not load the \.docx importer right now.*reload the page/i,
      );
    } finally {
      vi.doUnmock('mammoth');
      vi.resetModules();
    }
  });
});
