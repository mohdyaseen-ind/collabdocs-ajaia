import { describe, expect, it } from 'vitest';
import { docToMarkdown, toSafeFilename } from '../src/lib/exportMarkdown';

describe('exportMarkdown', () => {
  it('serializes Tiptap JSON nodes and marks into readable Markdown', () => {
    const markdown = docToMarkdown({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Title' }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', marks: [{ type: 'bold' }], text: 'Bold' },
            { type: 'text', text: ' and ' },
            { type: 'text', marks: [{ type: 'italic' }], text: 'italic' },
            { type: 'text', text: ' and ' },
            { type: 'text', marks: [{ type: 'underline' }], text: 'underlined' },
          ],
        },
        {
          type: 'bulletList',
          content: [
            { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'One' }] }] },
            { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Two' }] }] },
          ],
        },
        {
          type: 'orderedList',
          content: [
            { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Alpha' }] }] },
            { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Beta' }] }] },
          ],
        },
      ],
    });

    expect(markdown).toContain('# Title');
    expect(markdown).toContain('**Bold** and *italic* and <u>underlined</u>');
    expect(markdown).toContain('- One\n- Two');
    expect(markdown).toContain('1. Alpha\n2. Beta');
  });

  it('produces safe kebab-case filenames', () => {
    expect(toSafeFilename('Q1 Product Roadmap / Draft!')).toBe('q1-product-roadmap-draft.md');
    expect(toSafeFilename('   ')).toBe('document.md');
  });
});
