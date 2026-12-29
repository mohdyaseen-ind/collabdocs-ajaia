import { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import Box from '@mui/material/Box';
import Tooltip from '@mui/material/Tooltip';
import CodeOutlinedIcon from '@mui/icons-material/CodeOutlined';
import FormatBoldOutlinedIcon from '@mui/icons-material/FormatBoldOutlined';
import FormatItalicOutlinedIcon from '@mui/icons-material/FormatItalicOutlined';
import FormatListBulletedOutlinedIcon from '@mui/icons-material/FormatListBulletedOutlined';
import FormatListNumberedOutlinedIcon from '@mui/icons-material/FormatListNumberedOutlined';
import FormatQuoteOutlinedIcon from '@mui/icons-material/FormatQuoteOutlined';
import FormatUnderlinedOutlinedIcon from '@mui/icons-material/FormatUnderlinedOutlined';
import HorizontalRuleOutlinedIcon from '@mui/icons-material/HorizontalRuleOutlined';
import RedoOutlinedIcon from '@mui/icons-material/RedoOutlined';
import SubjectOutlinedIcon from '@mui/icons-material/SubjectOutlined';
import UndoOutlinedIcon from '@mui/icons-material/UndoOutlined';

interface EditorToolbarProps {
  editor: Editor | null;
  controlsId: string;
  readonly: boolean;
  onAnnounce: (message: string) => void;
}

const iconSx = { fontSize: 18 } as const;

const headingLabelSx = {
  fontSize: '0.75rem',
  fontWeight: 700,
  letterSpacing: '-0.02em',
  lineHeight: 1,
} as const;

/**
 * Accessible formatting toolbar using native `focusgroup="toolbar wrap"` with
 * a roving-tabindex fallback for browsers lacking focusgroup support.
 */
export function EditorToolbar({ editor, controlsId, readonly, onAnnounce }: EditorToolbarProps) {
  const barRef = useRef<HTMLDivElement>(null);
  const [, setTick] = useState(0);

  // Re-render toolbar active states whenever selection or content changes.
  useEffect(() => {
    if (!editor) return;
    const handleUpdate = () => setTick((t) => t + 1);
    editor.on('transaction', handleUpdate);
    editor.on('selectionUpdate', handleUpdate);
    return () => {
      editor.off('transaction', handleUpdate);
      editor.off('selectionUpdate', handleUpdate);
    };
  }, [editor]);

  // Roving-tabindex fallback when native `focusgroup` is unsupported.
  useEffect(() => {
    const bar = barRef.current;
    if (!bar || 'focusGroup' in HTMLElement.prototype) return;

    const getItems = () =>
      Array.from(bar.querySelectorAll<HTMLButtonElement>('button[type="button"]'));

    const items = getItems();
    items.forEach((btn, idx) => {
      btn.tabIndex = idx === 0 ? 0 : -1;
    });

    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLButtonElement | null;
      if (!target) return;
      const currentItems = getItems();
      if (!currentItems.includes(target)) return;
      currentItems.forEach((btn) => {
        btn.tabIndex = btn === target ? 0 : -1;
      });
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const currentItems = getItems();
      const idx = currentItems.indexOf(document.activeElement as HTMLButtonElement);
      if (idx === -1) return;

      const rtl = getComputedStyle(bar).direction === 'rtl';
      let nextIdx: number | null = null;
      if (e.key === 'ArrowRight') nextIdx = (idx + (rtl ? -1 : 1) + currentItems.length) % currentItems.length;
      if (e.key === 'ArrowLeft') nextIdx = (idx + (rtl ? 1 : -1) + currentItems.length) % currentItems.length;
      if (e.key === 'Home') nextIdx = 0;
      if (e.key === 'End') nextIdx = currentItems.length - 1;

      if (nextIdx !== null) {
        e.preventDefault();
        currentItems[nextIdx].focus();
      }
    };

    bar.addEventListener('focusin', handleFocusIn);
    bar.addEventListener('keydown', handleKeyDown);
    return () => {
      bar.removeEventListener('focusin', handleFocusIn);
      bar.removeEventListener('keydown', handleKeyDown);
    };
  }, [editor, readonly]);

  if (!editor || readonly) return null;

  const canUndo = editor.can().undo();
  const canRedo = editor.can().redo();

  const runToggle = (label: string, fn: () => boolean, isNowActive: () => boolean) => {
    fn();
    onAnnounce(`${label} ${isNowActive() ? 'on' : 'off'}`);
  };

  return (
    <div
      ref={barRef}
      role="toolbar"
      aria-label="Text formatting"
      aria-controls={controlsId}
      className="no-print editor-toolbar"
      {...({ focusgroup: 'toolbar wrap' } as Record<string, string>)}
    >
      {/* History (action buttons: no aria-pressed) */}
      <div role="group" aria-label="History" className="toolbar-group">
        <Tooltip title="Undo (Ctrl/⌘Z)" placement="bottom" enterDelay={350} disableInteractive>
          <button
            type="button"
            className="toolbar-btn"
            aria-label="Undo"
            aria-disabled={!canUndo}
            onClick={() => {
              if (!canUndo) return;
              editor.chain().focus().undo().run();
              onAnnounce('Undid last change');
            }}
          >
            <UndoOutlinedIcon aria-hidden="true" sx={iconSx} />
          </button>
        </Tooltip>
        <Tooltip title="Redo (Ctrl/⌘⇧Z)" placement="bottom" enterDelay={350} disableInteractive>
          <button
            type="button"
            className="toolbar-btn"
            aria-label="Redo"
            aria-disabled={!canRedo}
            onClick={() => {
              if (!canRedo) return;
              editor.chain().focus().redo().run();
              onAnnounce('Redid change');
            }}
          >
            <RedoOutlinedIcon aria-hidden="true" sx={iconSx} />
          </button>
        </Tooltip>
      </div>

      <span role="separator" aria-orientation="vertical" className="toolbar-separator" />

      {/* Block level (mutually exclusive toggles) */}
      <div role="group" aria-label="Text style" className="toolbar-group">
        <Tooltip title="Normal text" placement="bottom" enterDelay={350} disableInteractive>
          <button
            type="button"
            className="toolbar-btn"
            aria-label="Paragraph"
            aria-pressed={
              editor.isActive('paragraph') &&
              !editor.isActive('heading') &&
              !editor.isActive('bulletList') &&
              !editor.isActive('orderedList') &&
              !editor.isActive('blockquote') &&
              !editor.isActive('codeBlock')
            }
            onClick={() => {
              editor.chain().focus().setParagraph().run();
              onAnnounce('Normal text');
            }}
          >
            <SubjectOutlinedIcon aria-hidden="true" sx={iconSx} />
          </button>
        </Tooltip>
        <Tooltip title="Heading 1" placement="bottom" enterDelay={350} disableInteractive>
          <button
            type="button"
            className="toolbar-btn"
            aria-label="Heading 1"
            aria-pressed={editor.isActive('heading', { level: 1 })}
            onClick={() =>
              runToggle(
                'Heading 1',
                () => editor.chain().focus().toggleHeading({ level: 1 }).run(),
                () => editor.isActive('heading', { level: 1 }),
              )
            }
          >
            <Box component="span" aria-hidden="true" sx={headingLabelSx}>
              H1
            </Box>
          </button>
        </Tooltip>
        <Tooltip title="Heading 2" placement="bottom" enterDelay={350} disableInteractive>
          <button
            type="button"
            className="toolbar-btn"
            aria-label="Heading 2"
            aria-pressed={editor.isActive('heading', { level: 2 })}
            onClick={() =>
              runToggle(
                'Heading 2',
                () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
                () => editor.isActive('heading', { level: 2 }),
              )
            }
          >
            <Box component="span" aria-hidden="true" sx={headingLabelSx}>
              H2
            </Box>
          </button>
        </Tooltip>
        <Tooltip title="Heading 3" placement="bottom" enterDelay={350} disableInteractive>
          <button
            type="button"
            className="toolbar-btn"
            aria-label="Heading 3"
            aria-pressed={editor.isActive('heading', { level: 3 })}
            onClick={() =>
              runToggle(
                'Heading 3',
                () => editor.chain().focus().toggleHeading({ level: 3 }).run(),
                () => editor.isActive('heading', { level: 3 }),
              )
            }
          >
            <Box component="span" aria-hidden="true" sx={headingLabelSx}>
              H3
            </Box>
          </button>
        </Tooltip>
      </div>

      <span role="separator" aria-orientation="vertical" className="toolbar-separator" />

      {/* Inline marks */}
      <div role="group" aria-label="Inline formatting" className="toolbar-group">
        <Tooltip title="Bold (Ctrl/⌘B)" placement="bottom" enterDelay={350} disableInteractive>
          <button
            type="button"
            className="toolbar-btn"
            aria-label="Bold"
            aria-pressed={editor.isActive('bold')}
            onClick={() =>
              runToggle(
                'Bold',
                () => editor.chain().focus().toggleBold().run(),
                () => editor.isActive('bold'),
              )
            }
          >
            <FormatBoldOutlinedIcon aria-hidden="true" sx={iconSx} />
          </button>
        </Tooltip>
        <Tooltip title="Italic (Ctrl/⌘I)" placement="bottom" enterDelay={350} disableInteractive>
          <button
            type="button"
            className="toolbar-btn"
            aria-label="Italic"
            aria-pressed={editor.isActive('italic')}
            onClick={() =>
              runToggle(
                'Italic',
                () => editor.chain().focus().toggleItalic().run(),
                () => editor.isActive('italic'),
              )
            }
          >
            <FormatItalicOutlinedIcon aria-hidden="true" sx={iconSx} />
          </button>
        </Tooltip>
        <Tooltip title="Underline (Ctrl/⌘U)" placement="bottom" enterDelay={350} disableInteractive>
          <button
            type="button"
            className="toolbar-btn"
            aria-label="Underline"
            aria-pressed={editor.isActive('underline')}
            onClick={() =>
              runToggle(
                'Underline',
                () => editor.chain().focus().toggleUnderline().run(),
                () => editor.isActive('underline'),
              )
            }
          >
            <FormatUnderlinedOutlinedIcon aria-hidden="true" sx={iconSx} />
          </button>
        </Tooltip>
      </div>

      <span role="separator" aria-orientation="vertical" className="toolbar-separator" />

      {/* Lists */}
      <div role="group" aria-label="Lists" className="toolbar-group">
        <Tooltip title="Bulleted list" placement="bottom" enterDelay={350} disableInteractive>
          <button
            type="button"
            className="toolbar-btn"
            aria-label="Bulleted list"
            aria-pressed={editor.isActive('bulletList')}
            onClick={() =>
              runToggle(
                'Bulleted list',
                () => editor.chain().focus().toggleBulletList().run(),
                () => editor.isActive('bulletList'),
              )
            }
          >
            <FormatListBulletedOutlinedIcon aria-hidden="true" sx={iconSx} />
          </button>
        </Tooltip>
        <Tooltip title="Numbered list" placement="bottom" enterDelay={350} disableInteractive>
          <button
            type="button"
            className="toolbar-btn"
            aria-label="Numbered list"
            aria-pressed={editor.isActive('orderedList')}
            onClick={() =>
              runToggle(
                'Numbered list',
                () => editor.chain().focus().toggleOrderedList().run(),
                () => editor.isActive('orderedList'),
              )
            }
          >
            <FormatListNumberedOutlinedIcon aria-hidden="true" sx={iconSx} />
          </button>
        </Tooltip>
      </div>

      <span role="separator" aria-orientation="vertical" className="toolbar-separator" />

      {/* Blocks */}
      <div role="group" aria-label="Blocks" className="toolbar-group">
        <Tooltip title="Blockquote" placement="bottom" enterDelay={350} disableInteractive>
          <button
            type="button"
            className="toolbar-btn"
            aria-label="Quote"
            aria-pressed={editor.isActive('blockquote')}
            onClick={() =>
              runToggle(
                'Quote',
                () => editor.chain().focus().toggleBlockquote().run(),
                () => editor.isActive('blockquote'),
              )
            }
          >
            <FormatQuoteOutlinedIcon aria-hidden="true" sx={iconSx} />
          </button>
        </Tooltip>
        <Tooltip title="Code block" placement="bottom" enterDelay={350} disableInteractive>
          <button
            type="button"
            className="toolbar-btn"
            aria-label="Code block"
            aria-pressed={editor.isActive('codeBlock')}
            onClick={() =>
              runToggle(
                'Code block',
                () => editor.chain().focus().toggleCodeBlock().run(),
                () => editor.isActive('codeBlock'),
              )
            }
          >
            <CodeOutlinedIcon aria-hidden="true" sx={iconSx} />
          </button>
        </Tooltip>
        <Tooltip
          title="Insert horizontal divider"
          placement="bottom"
          enterDelay={350}
          disableInteractive
        >
          <button
            type="button"
            className="toolbar-btn"
            aria-label="Horizontal divider"
            onClick={() => {
              editor.chain().focus().setHorizontalRule().run();
              onAnnounce('Inserted divider');
            }}
          >
            <HorizontalRuleOutlinedIcon aria-hidden="true" sx={iconSx} />
          </button>
        </Tooltip>
      </div>
    </div>
  );
}
