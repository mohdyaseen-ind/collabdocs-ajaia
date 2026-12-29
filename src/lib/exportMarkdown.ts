import type { JSONContent } from '@tiptap/core';
import type { ProseMirrorDoc } from '../types/database';

function renderMarks(node: JSONContent): string {
  const raw = node.text ?? '';
  if (!node.marks || node.marks.length === 0) return raw;

  return node.marks.reduce((acc, mark) => {
    switch (mark.type) {
      case 'bold':
        return `**${acc}**`;
      case 'italic':
        return `*${acc}*`;
      case 'underline':
        return `<u>${acc}</u>`;
      case 'strike':
        return `~~${acc}~~`;
      case 'code':
        return `\`${acc}\``;
      default:
        return acc;
    }
  }, raw);
}

function renderInline(nodes?: JSONContent[]): string {
  if (!nodes || nodes.length === 0) return '';
  return nodes
    .map((node) => {
      if (node.type === 'text') return renderMarks(node);
      if (node.type === 'hardBreak') return '  \n';
      return '';
    })
    .join('');
}

function renderList(node: JSONContent, ordered: boolean, depth = 0): string {
  const indent = '  '.repeat(depth);
  const items = node.content ?? [];
  return items
    .map((item, index) => {
      const marker = ordered ? `${index + 1}.` : '-';
      const children = item.content ?? [];
      const parts: string[] = [];

      children.forEach((child, childIdx) => {
        if (child.type === 'paragraph') {
          const text = renderInline(child.content);
          parts.push(childIdx === 0 ? `${indent}${marker} ${text}` : `${indent}  ${text}`);
        } else if (child.type === 'bulletList') {
          parts.push(renderList(child, false, depth + 1));
        } else if (child.type === 'orderedList') {
          parts.push(renderList(child, true, depth + 1));
        } else {
          parts.push(`${indent}  ${renderBlock(child, depth + 1)}`);
        }
      });

      return parts.join('\n');
    })
    .join('\n');
}

function renderBlock(node: JSONContent, depth = 0): string {
  switch (node.type) {
    case 'paragraph':
      return renderInline(node.content);
    case 'heading': {
      const level = Math.min(3, Math.max(1, Number(node.attrs?.level ?? 1)));
      return `${'#'.repeat(level)} ${renderInline(node.content)}`;
    }
    case 'bulletList':
      return renderList(node, false, depth);
    case 'orderedList':
      return renderList(node, true, depth);
    case 'blockquote':
      return (node.content ?? [])
        .map((child) => renderBlock(child, depth))
        .join('\n\n')
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n');
    case 'codeBlock': {
      const lang = typeof node.attrs?.language === 'string' ? node.attrs.language : '';
      const code = (node.content ?? []).map((n) => n.text ?? '').join('');
      return `\`\`\`${lang}\n${code}\n\`\`\``;
    }
    case 'horizontalRule':
      return '---';
    default:
      return renderInline(node.content);
  }
}

export function docToMarkdown(doc: ProseMirrorDoc): string {
  const blocks = (doc.content ?? []).map((node) => renderBlock(node));
  return `${blocks.join('\n\n').trim()}\n`;
}

export function toSafeFilename(title: string, extension = '.md'): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return `${base || 'document'}${extension}`;
}

export function downloadMarkdownFile(title: string, doc: ProseMirrorDoc): void {
  const markdown = docToMarkdown(doc);
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = toSafeFilename(title, '.md');
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
