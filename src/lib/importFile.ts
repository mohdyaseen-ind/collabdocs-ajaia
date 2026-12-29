import DOMPurify from 'dompurify';
import { getSchema } from '@tiptap/core';
import { DOMParser as ProseMirrorDOMParser } from '@tiptap/pm/model';
import { marked } from 'marked';
import { editorExtensions } from './extensions';
import { sanitizeDocTitle } from './format';
import { EMPTY_DOC, type ProseMirrorDoc, type SourceType } from '../types/database';

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024; // 2 MB
export const SUPPORTED_EXTENSIONS = ['.txt', '.md', '.docx'] as const;
export const SUPPORTED_FILE_ACCEPT =
  '.txt,.md,.docx,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// Tags supported directly by our Tiptap StarterKit schema (no attributes allowed).
const SCHEMA_HTML_TAGS = [
  'p',
  'br',
  'h1',
  'h2',
  'h3',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'strike',
  'ul',
  'ol',
  'li',
  'blockquote',
  'code',
  'pre',
  'hr',
  '#text',
];

// Additional harmless structural tags kept through DOMPurify solely so we can
// normalize headings (h4-h6 -> h3) and unwrap link/table text instead of silently
// deleting readable prose. Active/dangerous tags (<script>, <style>, <iframe>,
// <svg>, <object>, etc.) are excluded and destroyed along with their contents.
const UNWRAP_SAFE_TAGS = [
  'h4',
  'h5',
  'h6',
  'a',
  'span',
  'div',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
];

export interface ParsedImportResult {
  title: string;
  content: ProseMirrorDoc;
  sourceType: Exclude<SourceType, 'created'>;
  warnings: string[];
}

export class ImportValidationError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ImportValidationError';
  }
}

export function getFileExtension(fileName: string): string {
  const dotIndex = fileName.lastIndexOf('.');
  if (dotIndex === -1) return '';
  return fileName.slice(dotIndex).toLowerCase();
}

export function validateImportFile(file: File): Exclude<SourceType, 'created'> {
  const ext = getFileExtension(file.name);
  if (ext !== '.txt' && ext !== '.md' && ext !== '.docx') {
    throw new ImportValidationError(
      `Unsupported file type "${ext || 'unknown'}". Supported formats: .txt, .md, and .docx (max 2 MB).`,
    );
  }
  if (file.size === 0) {
    throw new ImportValidationError('This file is empty. Choose a file with text content to import.');
  }
  if (file.size > MAX_IMPORT_BYTES) {
    throw new ImportValidationError(
      `File is too large (${(file.size / (1024 * 1024)).toFixed(2)} MB). Maximum supported size is 2 MB.`,
    );
  }
  return ext.slice(1) as Exclude<SourceType, 'created'>;
}

/**
 * Strictly sanitize converted HTML before passing it to ProseMirror's DOMParser.
 * Mirrors native Sanitizer API defaults by removing disallowed element contents,
 * aria-*, data-*, and all attributes.
 */
export function sanitizeImportedHtml(
  rawHtml: string,
  options: { preserveSafeContainers?: boolean } = {},
): string {
  const allowedTags = options.preserveSafeContainers
    ? [...SCHEMA_HTML_TAGS, ...UNWRAP_SAFE_TAGS]
    : [...SCHEMA_HTML_TAGS, 'h4', 'h5', 'h6'];

  return DOMPurify.sanitize(rawHtml, {
    ALLOWED_TAGS: allowedTags,
    ALLOWED_ATTR: [],
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    KEEP_CONTENT: false,
  });
}

function normalizeSanitizedDom(body: HTMLElement): string[] {
  const notes: string[] = [];

  // 1. Remap h4–h6 to h3 BEFORE ProseMirror parses (StarterKit only supports H1–H3).
  for (const heading of Array.from(body.querySelectorAll('h4, h5, h6'))) {
    const h3 = body.ownerDocument.createElement('h3');
    h3.append(...Array.from(heading.childNodes));
    heading.replaceWith(h3);
  }

  // 2. Preserve table text as readable paragraphs (separated by " | ") with a note.
  const tables = Array.from(body.querySelectorAll('table'));
  if (tables.length > 0) {
    notes.push('Tables were converted to plain text rows because table blocks are not supported.');
    for (const table of tables) {
      const replacementNodes: HTMLElement[] = [];
      for (const row of Array.from(table.querySelectorAll('tr'))) {
        const cells = Array.from(row.querySelectorAll('th, td'))
          .map((cell) => (cell.textContent ?? '').replace(/\s+/g, ' ').trim())
          .filter(Boolean);
        if (cells.length > 0) {
          const p = body.ownerDocument.createElement('p');
          p.textContent = cells.join(' | ');
          replacementNodes.push(p);
        }
      }
      table.replaceWith(...replacementNodes);
    }
  }

  // 3. Unwrap links (keep label text, drop href) with a single note.
  const links = Array.from(body.querySelectorAll('a'));
  if (links.length > 0) {
    notes.push('Hyperlink text was kept; link URLs are stripped during import.');
    for (const anchor of links) {
      anchor.replaceWith(...Array.from(anchor.childNodes));
    }
  }

  // 4. Unwrap generic containers (span, div) while keeping inline/block children intact.
  for (const el of Array.from(body.querySelectorAll('span, div'))) {
    el.replaceWith(...Array.from(el.childNodes));
  }

  return notes;
}

const editorSchema = getSchema(editorExtensions);

function htmlToProseMirrorDoc(rawHtml: string): { content: ProseMirrorDoc; notes: string[] } {
  const cleanHtml = sanitizeImportedHtml(rawHtml, { preserveSafeContainers: true });
  if (!cleanHtml.trim()) {
    return { content: EMPTY_DOC, notes: [] };
  }
  const parsed = new DOMParser().parseFromString(cleanHtml, 'text/html');
  const notes = normalizeSanitizedDom(parsed.body);
  const generated = ProseMirrorDOMParser.fromSchema(editorSchema)
    .parse(parsed.body)
    .toJSON() as ProseMirrorDoc;

  if (!generated.content || generated.content.length === 0) {
    return { content: EMPTY_DOC, notes };
  }
  return { content: generated, notes };
}

/**
 * Build ProseMirror JSON paragraphs directly from plain text — no HTML parsing needed.
 * Strips null bytes (\u0000), which PostgreSQL jsonb rejects with 22P05.
 */
export function parsePlainTextToDoc(rawText: string): ProseMirrorDoc {
  const normalized = rawText.replace(/\u0000/g, '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  if (lines.every((line) => line.length === 0)) {
    return EMPTY_DOC;
  }

  return {
    type: 'doc',
    content: lines.map((line) =>
      line.length > 0
        ? { type: 'paragraph', content: [{ type: 'text', text: line }] }
        : { type: 'paragraph' },
    ),
  };
}

export function parseMarkdownToDoc(markdown: string): ProseMirrorDoc {
  return parseMarkdownWithWarnings(markdown).content;
}

export function parseMarkdownWithWarnings(markdown: string): {
  content: ProseMirrorDoc;
  warnings: string[];
} {
  const normalized = markdown.replace(/\u0000/g, '').replace(/\r\n?/g, '\n');
  const rawHtml = marked.parse(normalized, {
    gfm: true,
    breaks: true,
    async: false,
  });
  const { content, notes } = htmlToProseMirrorDoc(rawHtml);
  return { content, warnings: notes };
}

function isDynamicImportError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === 'ChunkLoadError') return true;
  const msg = err.message.toLowerCase();
  return (
    msg.includes('dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('loading chunk') ||
    msg.includes('failed to fetch module')
  );
}

export async function parseDocxBufferToDoc(
  arrayBuffer: ArrayBuffer,
): Promise<{ content: ProseMirrorDoc; warnings: string[] }> {
  let mammothMod: typeof import('mammoth') & { default?: typeof import('mammoth') };
  try {
    // Code-split mammoth so .docx parsing does not bloat the initial login/dashboard bundle.
    mammothMod = await import('mammoth');
  } catch (err) {
    throw new ImportValidationError(
      'Could not load the .docx importer right now. Check your connection, reload the page, and try again.',
      { cause: err },
    );
  }

  try {
    const mammoth = (mammothMod.default ?? mammothMod) as typeof import('mammoth');
    // Mammoth's Node entrypoint expects `{ buffer }`, while its browser build expects `{ arrayBuffer }`.
    const maybeProcess = (globalThis as { process?: { versions?: { node?: string } } }).process;
    const maybeBuffer = (globalThis as { Buffer?: { from: (ab: ArrayBuffer) => unknown } }).Buffer;
    const mammothInput = (
      maybeProcess?.versions?.node && maybeBuffer
        ? { buffer: maybeBuffer.from(arrayBuffer) }
        : { arrayBuffer }
    ) as { arrayBuffer: ArrayBuffer };

    // Mammoth omits Word underlines unless explicitly mapped with "u => u".
    // Also map Word Heading 4–6 cleanly to h3 so hierarchy stays within H1–H3.
    const result = await mammoth.convertToHtml(
      mammothInput,
      {
        styleMap: [
          'u => u',
          "p[style-name='Heading 4'] => h3:fresh",
          "p[style-name='Heading 5'] => h3:fresh",
          "p[style-name='Heading 6'] => h3:fresh",
        ],
      },
    );

    const cleanValue = result.value.replace(/\u0000/g, '');
    const { content, notes } = htmlToProseMirrorDoc(cleanValue);
    const mammothWarnings = result.messages
      .filter((msg) => msg.type === 'warning' || msg.type === 'error')
      .map((msg) => msg.message);

    return {
      content,
      warnings: [...notes, ...mammothWarnings].slice(0, 5),
    };
  } catch (err) {
    if (isDynamicImportError(err)) {
      throw new ImportValidationError(
        'Could not load the .docx importer right now. Check your connection, reload the page, and try again.',
        { cause: err },
      );
    }
    throw new ImportValidationError(
      'Could not read this .docx file. Make sure it is a valid Word document (.docx, not legacy .doc or a renamed file).',
      { cause: err },
    );
  }
}

export async function parseImportFile(file: File): Promise<ParsedImportResult> {
  const sourceType = validateImportFile(file);
  const title = sanitizeDocTitle(file.name, {
    stripExtension: true,
    fallback: 'Imported Document',
  });

  if (sourceType === 'txt') {
    const text = await file.text();
    return {
      title,
      content: parsePlainTextToDoc(text),
      sourceType,
      warnings: [],
    };
  }

  if (sourceType === 'md') {
    const text = await file.text();
    const { content, warnings } = parseMarkdownWithWarnings(text);
    return {
      title,
      content,
      sourceType,
      warnings,
    };
  }

  const buffer = await file.arrayBuffer();
  const { content, warnings } = await parseDocxBufferToDoc(buffer);
  return {
    title,
    content,
    sourceType,
    warnings,
  };
}
