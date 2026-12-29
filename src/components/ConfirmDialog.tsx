import { useId } from 'react';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Accessible confirmation dialog built on MUI Dialog with safe-action autofocus.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive = true,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId();
  const descId = useId();

  const handleClose = () => {
    if (busy) return;
    onCancel();
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      disableRestoreFocus={false}
      aria-labelledby={titleId}
      aria-describedby={descId}
      slotProps={{
        paper: {
          sx: {
            width: 'min(92vw, 26rem)',
            maxWidth: 'none',
          },
        },
      }}
    >
      <DialogTitle
        id={titleId}
        sx={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 2,
          pb: 1,
          pr: 2,
          fontSize: 18,
          fontWeight: 600,
          letterSpacing: '-0.015em',
          color: 'text.primary',
        }}
      >
        <span>{title}</span>
        <IconButton
          size="small"
          disabled={busy}
          onClick={handleClose}
          aria-label="Close dialog"
          sx={{ mt: -0.25, mr: -0.5, color: 'text.secondary' }}
        >
          <CloseOutlinedIcon fontSize="small" aria-hidden="true" />
        </IconButton>
      </DialogTitle>
      <DialogContent sx={{ pb: 1 }}>
        <DialogContentText
          id={descId}
          sx={{ fontSize: 14, lineHeight: 1.6, color: 'text.secondary' }}
        >
          {description}
        </DialogContentText>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5, pt: 2, gap: 1 }}>
        <Button
          variant="outlined"
          autoFocus={destructive}
          disabled={busy}
          onClick={handleClose}
        >
          {cancelLabel}
        </Button>
        <Button
          variant="contained"
          color={destructive ? 'error' : 'primary'}
          autoFocus={!destructive}
          disabled={busy}
          onClick={onConfirm}
        >
          {busy ? 'Working…' : confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
