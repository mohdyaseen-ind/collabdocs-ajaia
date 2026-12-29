import { crc32 } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  ImportValidationError,
  MAX_IMPORT_BYTES,
  parseDocxBufferToDoc,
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
});
