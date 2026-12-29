import StarterKit from '@tiptap/starter-kit';

// Shared extension configuration used by both RichTextEditor and file import
// (getSchema + ProseMirror DOMParser). Tiptap v3 bundles Underline inside StarterKit.
export const editorExtensions = [
  StarterKit.configure({
    heading: {
      levels: [1, 2, 3],
    },
    link: false,
  }),
];
