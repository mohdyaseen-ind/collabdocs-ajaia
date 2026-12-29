import { useEffect, useRef } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { editorExtensions } from '../lib/extensions';
import type { ProseMirrorDoc } from '../types/database';

interface RichTextEditorProps {
  id: string;
  initialContent: ProseMirrorDoc;
  contentResetKey: number;
  readonly: boolean;
  onReady: (editor: Editor | null) => void;
  onChange: (doc: ProseMirrorDoc) => void;
}

function buildEditorAttributes(id: string, readonly: boolean): Record<string, string> {
  const attrs: Record<string, string> = {
    id,
    'aria-label': readonly ? 'Document content (read-only)' : 'Document editor',
    spellcheck: 'true',
  };
  if (readonly) {
    attrs['aria-readonly'] = 'true';
  }
  return attrs;
}

export function RichTextEditor({
  id,
  initialContent,
  contentResetKey,
  readonly,
  onReady,
  onChange,
}: RichTextEditorProps) {
  const appliedResetKeyRef = useRef(contentResetKey);

  const editor = useEditor({
    extensions: editorExtensions,
    content: initialContent,
    editable: !readonly,
    editorProps: {
      attributes: buildEditorAttributes(id, readonly),
    },
    onUpdate: ({ editor: instance }) => {
      onChange(instance.getJSON());
    },
  });

  useEffect(() => {
    onReady(editor);
    return () => onReady(null);
  }, [editor, onReady]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.setOptions({
      editable: !readonly,
      editorProps: {
        attributes: buildEditorAttributes(id, readonly),
      },
    });
    if (readonly) {
      editor.view.dom.setAttribute('aria-readonly', 'true');
    } else {
      editor.view.dom.removeAttribute('aria-readonly');
    }
  }, [editor, id, readonly]);

  // Only replace document contents when contentResetKey actually advances (doc switch or Reload latest).
  useEffect(() => {
    if (!editor || contentResetKey === appliedResetKeyRef.current) return;
    appliedResetKeyRef.current = contentResetKey;
    editor.commands.setContent(initialContent, { emitUpdate: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, contentResetKey]);

  return <EditorContent editor={editor} />;
}
