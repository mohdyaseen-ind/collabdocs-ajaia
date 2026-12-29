import { Fragment, useCallback, useEffect, useId, useRef, useState } from 'react';
import Close from '@mui/icons-material/Close';
import DeleteOutlineOutlined from '@mui/icons-material/DeleteOutlineOutlined';
import LockOutlined from '@mui/icons-material/LockOutlined';
import PersonAddOutlined from '@mui/icons-material/PersonAddOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import FormControl from '@mui/material/FormControl';
import IconButton from '@mui/material/IconButton';
import InputLabel from '@mui/material/InputLabel';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Select from '@mui/material/Select';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { fetchProfilesDirectory } from '../lib/cache';
import { isValidEmail } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { ProfileRow, ShareRole } from '../types/database';
import { Avatar } from './Avatar';

interface CollaboratorEntry {
  id: string;
  userId: string;
  role: ShareRole;
  profile: ProfileRow;
}

interface ShareDialogProps {
  open: boolean;
  documentId: string;
  documentTitle: string;
  owner: ProfileRow;
  isOwner: boolean;
  onClose: () => void;
  onSharesChanged?: (count: number) => void;
}

export function ShareDialog({
  open,
  documentId,
  documentTitle,
  owner,
  isOwner,
  onClose,
  onSharesChanged,
}: ShareDialogProps) {
  const onSharesChangedRef = useRef(onSharesChanged);
  onSharesChangedRef.current = onSharesChanged;

  const titleId = useId();
  const emailInputId = useId();
  const roleLabelId = useId();
  const roleSelectId = useId();

  const [shares, setShares] = useState<CollaboratorEntry[]>([]);
  const [directory, setDirectory] = useState<ProfileRow[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<ShareRole>('viewer');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyShareId, setBusyShareId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadShares = useCallback(async () => {
    if (!supabase || !open) return;
    setLoading(true);
    setError(null);

    try {
      const [{ data: shareRows, error: shareErr }, profileRows] = await Promise.all([
        supabase
          .from('document_shares')
          .select('id, document_id, user_id, role, created_at')
          .eq('document_id', documentId)
          .order('created_at', { ascending: true }),
        fetchProfilesDirectory(),
      ]);

      if (shareErr) throw shareErr;

      const byId = new Map((profileRows ?? []).map((p) => [p.id, p]));
      const mapped: CollaboratorEntry[] = (shareRows ?? [])
        .map((row) => {
          const prof = byId.get(row.user_id);
          if (!prof) return null;
          return {
            id: row.id,
            userId: row.user_id,
            role: row.role,
            profile: prof,
          };
        })
        .filter((item): item is CollaboratorEntry => item !== null);

      setShares(mapped);
      setDirectory(profileRows ?? []);
      onSharesChangedRef.current?.(mapped.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load sharing settings.');
    } finally {
      setLoading(false);
    }
  }, [documentId, open]);

  useEffect(() => {
    if (!open) return;
    setShares([]);
    setEmail('');
    setRole('viewer');
    setBusyShareId(null);
    setNotice(null);
    setError(null);
    void loadShares();
  }, [loadShares, open]);

  // Use explicit INSERT / UPDATE (role) rather than PostgREST .upsert(), because
  // authenticated only holds column-level UPDATE (role) and not UPDATE on document_id/user_id.
  const handleGrantAccess = async (targetEmail: string, targetRole: ShareRole) => {
    if (!supabase || !isOwner) return;
    const normalized = targetEmail.trim().toLowerCase();
    setError(null);
    setNotice(null);

    if (!isValidEmail(normalized)) {
      setError('Enter a valid email address.');
      return;
    }

    if (normalized === owner.email.toLowerCase()) {
      setError('You already own this document.');
      return;
    }

    setSubmitting(true);
    try {
      const { data: targetProfile, error: lookupErr } = await supabase
        .from('profiles')
        .select('id, email, full_name, avatar_color, created_at')
        .eq('email', normalized)
        .maybeSingle();

      if (lookupErr) throw lookupErr;
      if (!targetProfile) {
        setError(`No CollabDocs account found for "${normalized}". Ask them to sign up first.`);
        return;
      }

      const existing = shares.find((s) => s.userId === targetProfile.id);
      if (existing) {
        if (existing.role === targetRole) {
          setNotice(`${targetProfile.full_name} already has ${targetRole} access.`);
          return;
        }
        const { error: updateErr } = await supabase
          .from('document_shares')
          .update({ role: targetRole })
          .eq('id', existing.id);
        if (updateErr) throw updateErr;
        setNotice(`Updated ${targetProfile.full_name} to ${targetRole}.`);
      } else {
        const { error: insertErr } = await supabase.from('document_shares').insert({
          document_id: documentId,
          user_id: targetProfile.id,
          role: targetRole,
        });

        // Handle concurrent duplicate-insert race cleanly by falling back to role update.
        if (insertErr?.code === '23505') {
          const { error: retryErr } = await supabase
            .from('document_shares')
            .update({ role: targetRole })
            .eq('document_id', documentId)
            .eq('user_id', targetProfile.id);
          if (retryErr) throw retryErr;
          setNotice(`Updated ${targetProfile.full_name} to ${targetRole}.`);
        } else if (insertErr) {
          throw insertErr;
        } else {
          setNotice(`Shared with ${targetProfile.full_name} as ${targetRole}.`);
        }
      }

      setEmail('');
      await loadShares();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update sharing permissions.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRoleChange = async (entry: CollaboratorEntry, nextRole: ShareRole) => {
    if (!supabase || !isOwner || entry.role === nextRole || busyShareId) return;
    setBusyShareId(entry.id);
    setError(null);
    setNotice(null);
    try {
      const { error: updateErr } = await supabase
        .from('document_shares')
        .update({ role: nextRole })
        .eq('id', entry.id);

      if (updateErr) throw updateErr;
      setShares((prev) => prev.map((s) => (s.id === entry.id ? { ...s, role: nextRole } : s)));
      setNotice(`Changed ${entry.profile.full_name}'s role to ${nextRole}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update collaborator role.');
    } finally {
      setBusyShareId(null);
    }
  };

  const handleRemove = async (entry: CollaboratorEntry) => {
    if (!supabase || !isOwner || busyShareId) return;
    setBusyShareId(entry.id);
    setError(null);
    setNotice(null);
    try {
      const { error: delErr } = await supabase
        .from('document_shares')
        .delete()
        .eq('id', entry.id);

      if (delErr) throw delErr;
      const next = shares.filter((s) => s.id !== entry.id);
      setShares(next);
      onSharesChangedRef.current?.(next.length);
      setNotice(`Removed ${entry.profile.full_name}'s access.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove collaborator.');
    } finally {
      setBusyShareId(null);
    }
  };

  const sharedUserIds = new Set(shares.map((s) => s.userId));
  const quickPickUsers = directory.filter(
    (person) => person.id !== owner.id && !sharedUserIds.has(person.id),
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="sm"
      aria-labelledby={titleId}
    >
      <DialogTitle id={titleId} sx={{ px: 3, pt: 2.5, pb: 1.5 }}>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography component="span" variant="h6" sx={{ display: 'block', lineHeight: 1.3 }}>
              Share document
            </Typography>
            <Typography
              variant="body2"
              color="text.secondary"
              noWrap
              sx={{ mt: 0.25 }}
            >
              {documentTitle}
            </Typography>
          </Box>
          <Tooltip title="Close">
            <IconButton
              aria-label="Close share dialog"
              onClick={onClose}
              size="small"
              sx={{
                color: 'text.secondary',
                '&:hover': { bgcolor: 'action.hover', color: 'text.primary' },
              }}
            >
              <Close fontSize="small" />
            </IconButton>
          </Tooltip>
        </Stack>
      </DialogTitle>

      <DialogContent sx={{ px: 3, pt: 1, pb: 3 }}>
        {isOwner ? (
          <Box
            component="form"
            onSubmit={(e) => {
              e.preventDefault();
              void handleGrantAccess(email, role);
            }}
            sx={{ mt: 0.5 }}
          >
            <Typography
              component="label"
              htmlFor={emailInputId}
              variant="caption"
              sx={{ display: 'block', fontWeight: 600, color: 'text.secondary', mb: 1 }}
            >
              Add teammate by email
            </Typography>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1.25}
              sx={{ alignItems: { xs: 'stretch', sm: 'flex-start' } }}
            >
              <TextField
                id={emailInputId}
                name="collaborator-email"
                type="email"
                size="small"
                fullWidth
                autoFocus
                placeholder="teammate@ajaia.demo"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) {
                    e.preventDefault();
                  }
                }}
                slotProps={{ htmlInput: { autoComplete: 'off' } }}
                sx={{ minWidth: 0, flex: 1 }}
              />
              <FormControl size="small" sx={{ minWidth: { xs: '100%', sm: 118 }, flexShrink: 0 }}>
                <InputLabel id={roleLabelId}>Role</InputLabel>
                <Select
                  id={roleSelectId}
                  labelId={roleLabelId}
                  label="Role"
                  name="collaborator-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as ShareRole)}
                  inputProps={{
                    id: `${roleSelectId}-input`,
                    name: 'collaborator-role',
                  }}
                >
                  <MenuItem value="viewer">Viewer</MenuItem>
                  <MenuItem value="editor">Editor</MenuItem>
                </Select>
              </FormControl>
              <Button
                type="submit"
                variant="contained"
                disabled={submitting || !email.trim()}
                startIcon={
                  submitting ? (
                    <CircularProgress size={14} color="inherit" />
                  ) : (
                    <PersonAddOutlined fontSize="small" />
                  )
                }
                sx={{ height: 40, flexShrink: 0, whiteSpace: 'nowrap' }}
              >
                {submitting ? 'Sharing…' : 'Share'}
              </Button>
            </Stack>

            {quickPickUsers.length > 0 && (
              <Stack
                direction="row"
                spacing={0.75}
                useFlexGap
                sx={{ mt: 1.5, flexWrap: 'wrap', alignItems: 'center' }}
              >
                <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 500 }}>
                  Quick add:
                </Typography>
                {quickPickUsers.slice(0, 4).map((person) => (
                  <Chip
                    key={person.id}
                    size="small"
                    variant="outlined"
                    clickable
                    disabled={submitting}
                    avatar={
                      <Box
                        component="span"
                        sx={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          borderRadius: '50%',
                          overflow: 'hidden',
                          flexShrink: 0,
                        }}
                      >
                        <Avatar name={person.full_name} color={person.avatar_color} size="sm" />
                      </Box>
                    }
                    label={person.full_name}
                    onClick={() => void handleGrantAccess(person.email, role)}
                    sx={{
                      height: 32,
                      bgcolor: 'background.default',
                      borderColor: 'divider',
                      color: 'text.primary',
                      '& .MuiChip-avatar': { width: 24, height: 24, ml: 0.5, mr: -0.25 },
                      '& .MuiChip-label': { px: 1, fontSize: '0.75rem' },
                      '&:hover': { bgcolor: '#F2F0EB', borderColor: '#D0CDC4' },
                    }}
                  />
                ))}
              </Stack>
            )}
          </Box>
        ) : (
          <Alert
            severity="info"
            icon={<LockOutlined fontSize="small" />}
            sx={{
              mt: 0.5,
              bgcolor: 'background.default',
              color: 'text.secondary',
              border: '1px solid',
              borderColor: 'divider',
              '& .MuiAlert-icon': { color: 'text.secondary' },
              '& .MuiAlert-message': { fontSize: '0.8125rem' },
            }}
          >
            Only the owner ({owner.full_name}) can change sharing settings.
          </Alert>
        )}

        {error && (
          <Alert
            severity="error"
            role="alert"
            sx={{
              mt: 2,
              bgcolor: 'error.light',
              border: '1px solid #FECACA',
              color: 'error.main',
              '& .MuiAlert-message': { fontSize: '0.8125rem' },
            }}
          >
            {error}
          </Alert>
        )}

        <Box component="span" role="status" aria-live="polite" className="sr-only">
          {notice ?? ''}
        </Box>
        {notice && (
          <Alert
            severity="success"
            role="note"
            sx={{
              mt: 2,
              bgcolor: 'success.light',
              border: '1px solid #BBF7D0',
              color: 'success.main',
              '& .MuiAlert-message': { fontSize: '0.8125rem' },
            }}
          >
            {notice}
          </Alert>
        )}

        <Box sx={{ mt: 3 }}>
          <Typography
            variant="overline"
            sx={{
              display: 'block',
              color: 'text.secondary',
              fontWeight: 600,
              letterSpacing: '0.06em',
              lineHeight: 1.5,
              mb: 1,
            }}
          >
            People with access
          </Typography>
          <Paper variant="outlined" sx={{ borderRadius: '12px', overflow: 'hidden' }}>
            <List disablePadding>
              <ListItem sx={{ px: 2, py: 1.25, gap: 1.5, justifyContent: 'space-between' }}>
                <Stack direction="row" spacing={1.25} sx={{ minWidth: 0, flex: 1, alignItems: 'center' }}>
                  <Avatar name={owner.full_name} color={owner.avatar_color} size="md" />
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography variant="body2" noWrap sx={{ fontWeight: 600, color: 'text.primary' }}>
                      {owner.full_name}
                    </Typography>
                    <Typography variant="caption" noWrap sx={{ display: 'block', color: 'text.secondary' }}>
                      {owner.email}
                    </Typography>
                  </Box>
                </Stack>
                <Chip
                  label="Owner"
                  size="small"
                  sx={{
                    bgcolor: 'primary.light',
                    color: 'primary.main',
                    fontSize: '0.75rem',
                    height: 24,
                    flexShrink: 0,
                  }}
                />
              </ListItem>

              {loading && (
                <>
                  <Divider component="li" />
                  <ListItem sx={{ px: 2, py: 2, gap: 1.25 }}>
                    <CircularProgress size={16} />
                    <Typography variant="body2" color="text.secondary">
                      Loading collaborators…
                    </Typography>
                  </ListItem>
                </>
              )}

              {!loading && shares.length === 0 && (
                <>
                  <Divider component="li" />
                  <ListItem sx={{ px: 2, py: 2 }}>
                    <Typography variant="body2" color="text.secondary">
                      Only the owner has access to this document right now.
                    </Typography>
                  </ListItem>
                </>
              )}

              {shares.map((entry) => {
                const rowBusy = busyShareId === entry.id;
                const rowLabelId = `share-role-label-${entry.id}`;
                const rowSelectId = `share-role-${entry.id}`;
                const rowForId = `share-role-for-${entry.id}`;

                return (
                  <Fragment key={entry.id}>
                    <Divider component="li" />
                    <ListItem
                      sx={{
                        px: 2,
                        py: 1.25,
                        gap: 1.5,
                        justifyContent: 'space-between',
                        flexWrap: { xs: 'wrap', sm: 'nowrap' },
                      }}
                    >
                      <Stack
                        direction="row"
                        spacing={1.25}
                        sx={{ minWidth: 0, flex: 1, alignItems: 'center' }}
                      >
                        <Avatar
                          name={entry.profile.full_name}
                          color={entry.profile.avatar_color}
                          size="md"
                        />
                        <Box sx={{ minWidth: 0, flex: 1 }}>
                          <Typography
                            variant="body2"
                            noWrap
                            sx={{ fontWeight: 600, color: 'text.primary' }}
                          >
                            {entry.profile.full_name}
                          </Typography>
                          <Typography
                            variant="caption"
                            noWrap
                            sx={{ display: 'block', color: 'text.secondary' }}
                          >
                            {entry.profile.email}
                          </Typography>
                        </Box>
                      </Stack>

                      {isOwner ? (
                        <Stack direction="row" spacing={0.75} sx={{ flexShrink: 0, alignItems: 'center' }}>
                          <FormControl size="small" sx={{ minWidth: 104 }}>
                            <InputLabel id={rowLabelId} className="sr-only">
                              Role for {entry.profile.full_name}
                            </InputLabel>
                            <Select
                              id={rowSelectId}
                              labelId={rowLabelId}
                              name={rowSelectId}
                              disabled={rowBusy}
                              value={entry.role}
                              aria-describedby={rowForId}
                              onChange={(e) =>
                                void handleRoleChange(entry, e.target.value as ShareRole)
                              }
                              inputProps={{
                                id: `${rowSelectId}-input`,
                                name: rowSelectId,
                                'aria-label': `Role for ${entry.profile.full_name}`,
                              }}
                              sx={{ fontSize: '0.8125rem' }}
                            >
                              <MenuItem value="viewer">Viewer</MenuItem>
                              <MenuItem value="editor">Editor</MenuItem>
                            </Select>
                            <span id={rowForId} className="sr-only">
                              for {entry.profile.full_name}
                            </span>
                          </FormControl>
                          <Tooltip title="Remove access">
                            <span>
                              <IconButton
                                size="small"
                                disabled={rowBusy}
                                onClick={() => void handleRemove(entry)}
                                aria-label={`Remove ${entry.profile.full_name}`}
                                sx={{
                                  color: 'text.secondary',
                                  '&:hover': { bgcolor: 'error.light', color: 'error.main' },
                                }}
                              >
                                {rowBusy ? (
                                  <CircularProgress size={16} color="inherit" />
                                ) : (
                                  <DeleteOutlineOutlined fontSize="small" />
                                )}
                              </IconButton>
                            </span>
                          </Tooltip>
                        </Stack>
                      ) : (
                        <Chip
                          label={entry.role}
                          size="small"
                          sx={{
                            textTransform: 'capitalize',
                            bgcolor: '#F1F5F9',
                            color: '#475569',
                            fontSize: '0.75rem',
                            height: 24,
                            flexShrink: 0,
                          }}
                        />
                      )}
                    </ListItem>
                  </Fragment>
                );
              })}
            </List>
          </Paper>
        </Box>
      </DialogContent>
    </Dialog>
  );
}
