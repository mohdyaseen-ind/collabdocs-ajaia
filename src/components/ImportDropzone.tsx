import { useId, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import UploadFileOutlinedIcon from '@mui/icons-material/UploadFileOutlined';

// Inlined so the dashboard bundle does not eagerly pull in marked/DOMPurify before import.
export const SUPPORTED_FILE_ACCEPT =
  '.txt,.md,.docx,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

interface ImportButtonProps {
  disabled?: boolean;
  importing?: boolean;
  onSelectFile: (file: File) => void;
}

export function ImportButton({ disabled, importing, onSelectFile }: ImportButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();

  return (
    <>
      <label htmlFor={inputId} className="sr-only">
        Import document file
      </label>
      <input
        id={inputId}
        name={inputId}
        ref={inputRef}
        type="file"
        accept={SUPPORTED_FILE_ACCEPT}
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onSelectFile(file);
        }}
      />
      <Button
        type="button"
        variant="outlined"
        disabled={disabled || importing}
        startIcon={<UploadFileOutlinedIcon fontSize="small" aria-hidden="true" />}
        onClick={() => inputRef.current?.click()}
        sx={{
          py: 0.875,
          fontSize: 14,
          '& .MuiButton-startIcon': { color: 'text.secondary' },
        }}
      >
        {importing ? 'Importing…' : 'Import file'}
      </Button>
    </>
  );
}

interface DropOverlayProps {
  onDropFile: (file: File) => void;
  children: React.ReactNode;
}

export function ImportDropArea({ onDropFile, children }: DropOverlayProps) {
  const [dragging, setDragging] = useState(false);
  const dragDepthRef = useRef(0);

  return (
    <Box
      sx={{ position: 'relative' }}
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        dragDepthRef.current += 1;
        setDragging(true);
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragDepthRef.current = 0;
        setDragging(false);
        const file = e.dataTransfer.files?.[0];
        if (file) onDropFile(file);
      }}
    >
      {children}
      {dragging && (
        <Box
          aria-hidden="true"
          sx={{
            pointerEvents: 'none',
            position: 'fixed',
            inset: 16,
            zIndex: (t) => t.zIndex.modal + 10,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '12px',
            border: '2px dashed',
            borderColor: 'primary.main',
            bgcolor: 'primary.light',
          }}
        >
          <Paper
            variant="outlined"
            sx={{
              display: 'flex',
              width: 56,
              height: 56,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '50%',
              borderColor: 'divider',
              bgcolor: 'background.paper',
              color: 'primary.main',
            }}
          >
            <UploadFileOutlinedIcon sx={{ fontSize: 20 }} aria-hidden="true" />
          </Paper>
          <Typography variant="h6" component="p" sx={{ mt: 2, fontWeight: 600, color: 'text.primary' }}>
            Drop to import as a new document
          </Typography>
          <Typography variant="body2" sx={{ mt: 0.5, color: 'text.secondary' }}>
            Supports .txt, .md, and .docx (max 2 MB)
          </Typography>
        </Box>
      )}
    </Box>
  );
}
