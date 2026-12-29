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

  it('serializes blockquote, codeBlock, horizontalRule, strike, code, hardBreak, and nested lists', () => {
    const markdown = docToMarkdown({
      type: 'doc',
      content: [
        {
          type: 'blockquote',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'First quote' }] },
            { type: 'paragraph', content: [{ type: 'text', text: 'Second quote' }] },
          ],
        },
        {
          type: 'codeBlock',
          attrs: { language: 'ts' },
          content: [{ type: 'text', text: 'const x = 1;' }],
        },
        {
          type: 'codeBlock',
          content: [{ type: 'text', text: 'plain code' }],
        },
        { type: 'horizontalRule' },
        {
          type: 'paragraph',
          content: [
            { type: 'text', marks: [{ type: 'strike' }], text: 'old' },
            { type: 'text', text: ' ' },
            { type: 'text', marks: [{ type: 'code' }], text: 'inline()' },
            { type: 'hardBreak' },
            { type: 'text', text: 'next line' },
          ],
        },
        {
          type: 'orderedList',
          content: [
            {
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Parent' }] },
                {
                  type: 'bulletList',
                  content: [
                    {
                      type: 'listItem',
                      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Child' }] }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    expect(markdown).toContain('> First quote\n> \n> Second quote');
    expect(markdown).toContain('```ts\nconst x = 1;\n```');
    expect(markdown).toContain('```\nplain code\n```');
    expect(markdown).toContain('\n---\n');
    expect(markdown).toContain('~~old~~ `inline()`  \nnext line');
    expect(markdown).toContain('1. Parent\n  - Child');
  });

  it('serializes empty documents cleanly', () => {
    expect(docToMarkdown({ type: 'doc', content: [] })).toBe('\n');
    expect(docToMarkdown({ type: 'doc', content: [{ type: 'paragraph' }] })).toBe('\n');
  });
});
