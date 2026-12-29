import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import ChatBubbleOutlineOutlined from '@mui/icons-material/ChatBubbleOutlineOutlined';
import CheckOutlined from '@mui/icons-material/CheckOutlined';
import CheckCircleOutlined from '@mui/icons-material/CheckCircleOutlined';
import CloseOutlined from '@mui/icons-material/CloseOutlined';
import DeleteOutlineOutlined from '@mui/icons-material/DeleteOutlineOutlined';
import ReplayOutlined from '@mui/icons-material/ReplayOutlined';
import SendOutlined from '@mui/icons-material/SendOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Divider from '@mui/material/Divider';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { fetchProfilesDirectory } from '../lib/cache';
import { formatRelativeTime } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { DocumentCommentRow, DocumentRole, ProfileRow } from '../types/database';
import { Avatar } from './Avatar';

type CommentFilter = 'open' | 'resolved' | 'all';
type CommentProfile = Pick<ProfileRow, 'id' | 'full_name' | 'email' | 'avatar_color'>;

const MAX_COMMENT_LENGTH = 2000;
const COMMENT_COLUMNS =
  'id, document_id, author_id, body, resolved, resolved_by, resolved_at, created_at';

interface CommentsDrawerProps {
  open: boolean;
  documentId: string;
  currentUserId: string;
  userRole: DocumentRole;
  onClose: () => void;
  onOpenCountChange?: (openCount: number) => void;
}

export function CommentsDrawer({
  open,
  documentId,
  currentUserId,
  userRole,
  onClose,
  onOpenCountChange,
}: CommentsDrawerProps) {
  const loadSeqRef = useRef(0);
  const onOpenCountChangeRef = useRef(onOpenCountChange);
  onOpenCountChangeRef.current = onOpenCountChange;

  const titleId = useId();
  const panelId = useId();
  const textareaId = useId();
  const counterId = useId();
  const tabIdPrefix = useId();

  const [comments, setComments] = useState<DocumentCommentRow[]>([]);
  const [profiles, setProfiles] = useState<Record<string, CommentProfile>>({});
  const [filter, setFilter] = useState<CommentFilter>('open');
  const [body, setBody] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const reportOpenCount = useCallback((rows: DocumentCommentRow[]) => {
    const count = rows.reduce((acc, row) => (row.resolved ? acc : acc + 1), 0);
    onOpenCountChangeRef.current?.(count);
  }, []);

  const loadComments = useCallback(async () => {
    if (!supabase || !open) return;
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);

    try {
      const [{ data: commentRows, error: commentErr }, profileRows] = await Promise.all([
        supabase
          .from('document_comments')
          .select(COMMENT_COLUMNS)
          .eq('document_id', documentId)
          .order('created_at', { ascending: true }),
        fetchProfilesDirectory(),
      ]);

      if (seq !== loadSeqRef.current) return;
      if (commentErr) throw commentErr;

      const byId: Record<string, CommentProfile> = {};
      for (const profile of profileRows ?? []) {
        byId[profile.id] = profile;
      }

      const loaded = commentRows ?? [];
      setProfiles(byId);
      setComments(loaded);
      reportOpenCount(loaded);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Could not load comments.');
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [documentId, open, reportOpenCount]);

  useEffect(() => {
    loadSeqRef.current += 1;
    setComments([]);
    setProfiles({});
    setFilter('open');
    setBody('');
    setBusyId(null);
    setError(null);
    setNotice(null);
  }, [documentId]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNotice(null);
    void loadComments();
  }, [loadComments, open]);

  const openCount = useMemo(
    () => comments.reduce((acc, row) => (row.resolved ? acc : acc + 1), 0),
    [comments],
  );
  const resolvedCount = comments.length - openCount;

  const filteredComments = useMemo(() => {
    if (filter === 'open') return comments.filter((row) => !row.resolved);
    if (filter === 'resolved') return comments.filter((row) => row.resolved);
    return comments;
  }, [comments, filter]);

  const tabs: Array<{ key: CommentFilter; label: string; count: number }> = [
    { key: 'open', label: 'Open', count: openCount },
    { key: 'resolved', label: 'Resolved', count: resolvedCount },
    { key: 'all', label: 'All', count: comments.length },
  ];

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!supabase || submitting) return;

    const trimmed = body.trim();
    if (!trimmed) {
      setError('Write a comment before posting.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      const { data: inserted, error: insertErr } = await supabase
        .from('document_comments')
        .insert({ document_id: documentId, body: trimmed })
        .select(COMMENT_COLUMNS)
        .single();

      if (insertErr) throw insertErr;

      setComments((prev) => {
        const next = [...prev, inserted];
        reportOpenCount(next);
        return next;
      });
      setBody('');
      setFilter((prev) => (prev === 'resolved' ? 'open' : prev));
      setNotice('Comment posted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not post comment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleResolve = async (row: DocumentCommentRow) => {
    if (!supabase || busyId) return;
    setBusyId(row.id);
    setError(null);
    setNotice(null);

    try {
      const { data: updated, error: updateErr } = await supabase
        .from('document_comments')
        .update({ resolved: !row.resolved })
        .eq('id', row.id)
        .select(COMMENT_COLUMNS)
        .single();

      if (updateErr) throw updateErr;

      setComments((prev) => {
        const next = prev.map((item) => (item.id === row.id ? updated : item));
        reportOpenCount(next);
        return next;
      });
      setNotice(updated.resolved ? 'Comment resolved.' : 'Comment reopened.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not update comment status.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (row: DocumentCommentRow) => {
    if (!supabase || busyId) return;
    setBusyId(row.id);
    setError(null);
    setNotice(null);

    try {
      const { data: deleted, error: delErr } = await supabase
        .from('document_comments')
        .delete()
        .eq('id', row.id)
        .select('id')
        .maybeSingle();

      if (delErr) throw delErr;
      if (!deleted) {
        throw new Error(
          'Could not delete this comment. It may already have been removed or your access changed.',
        );
      }

      setComments((prev) => {
        const next = prev.filter((item) => item.id !== row.id);
        reportOpenCount(next);
        return next;
      });
      setNotice('Comment deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete comment.');
    } finally {
      setBusyId(null);
    }
  };

  const charsLeft = MAX_COMMENT_LENGTH - body.length;
  const showCounter = body.length >= MAX_COMMENT_LENGTH - 400;
  const trimmedLength = body.trim().length;

  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
      aria-labelledby={titleId}
      slotProps={{
        paper: {
          sx: {
            width: { xs: '100vw', sm: 424 },
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            bgcolor: 'background.paper',
            borderLeft: '1px solid',
            borderColor: 'divider',
          },
        },
      }}
    >
      {/* Header */}
      <Box component="header" sx={{ flexShrink: 0, px: 2.5, pt: 2.5, pb: 0 }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <ChatBubbleOutlineOutlined
                fontSize="small"
                sx={{ color: 'primary.main', flexShrink: 0 }}
              />
              <Typography id={titleId} variant="h6" component="h2" sx={{ fontSize: '1.05rem', lineHeight: 1.3 }}>
                Comments
              </Typography>
              {openCount > 0 && (
                <Chip
                  size="small"
                  label={`${openCount} open`}
                  sx={{
                    height: 20,
                    bgcolor: 'primary.light',
                    color: 'primary.main',
                    fontVariantNumeric: 'tabular-nums',
                    '& .MuiChip-label': { px: 1, fontSize: '0.6875rem' },
                  }}
                />
              )}
            </Stack>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
              Document-level notes visible to everyone with access.
            </Typography>
          </Box>
          <Tooltip title="Close">
            <IconButton
              aria-label="Close comments drawer"
              onClick={onClose}
              size="small"
              sx={{
                color: 'text.secondary',
                '&:hover': { bgcolor: 'action.hover', color: 'text.primary' },
              }}
            >
              <CloseOutlined fontSize="small" />
            </IconButton>
          </Tooltip>
        </Stack>

        <Tabs
          value={filter}
          onChange={(_event, next: CommentFilter) => setFilter(next)}
          aria-label="Filter comments"
          sx={{ mt: 1.5, minHeight: 40 }}
        >
          {tabs.map((tab) => {
            const selected = filter === tab.key;
            return (
              <Tab
                key={tab.key}
                value={tab.key}
                id={`${tabIdPrefix}-${tab.key}`}
                aria-controls={panelId}
                sx={{ minWidth: 'auto', px: 1.25, mr: 1, fontSize: '0.8125rem' }}
                label={
                  <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                    <span>{tab.label}</span>
                    <Box
                      component="span"
                      sx={{
                        px: 0.75,
                        py: 0.125,
                        borderRadius: '999px',
                        fontSize: '0.6875rem',
                        fontWeight: 600,
                        lineHeight: 1.4,
                        fontVariantNumeric: 'tabular-nums',
                        bgcolor: selected ? 'primary.light' : '#F2F0EB',
                        color: selected ? 'primary.main' : 'text.secondary',
                      }}
                    >
                      {tab.count}
                    </Box>
                  </Stack>
                }
              />
            );
          })}
        </Tabs>
      </Box>

      <Divider />

      {/* Scrollable comment thread */}
      <Box
        id={panelId}
        role="tabpanel"
        aria-labelledby={`${tabIdPrefix}-${filter}`}
        sx={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          px: 2.5,
          py: 2,
        }}
      >
        {error && (
          <Alert
            severity="error"
            role="alert"
            sx={{
              mb: 1.5,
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
              mb: 1.5,
              bgcolor: 'success.light',
              border: '1px solid #BBF7D0',
              color: 'success.main',
              '& .MuiAlert-message': { fontSize: '0.8125rem' },
            }}
          >
            {notice}
          </Alert>
        )}

        {loading ? (
          <Stack
            spacing={1.25}
            aria-busy="true"
            sx={{ alignItems: 'center', justifyContent: 'center', py: 6 }}
          >
            <CircularProgress size={24} />
            <Typography variant="caption" color="text.secondary">
              Loading comments…
            </Typography>
          </Stack>
        ) : filteredComments.length === 0 ? (
          <Paper
            variant="outlined"
            sx={{
              borderRadius: '12px',
              borderStyle: 'dashed',
              borderColor: '#D0CDC4',
              bgcolor: 'background.default',
              px: 2.5,
              py: 5,
              textAlign: 'center',
            }}
          >
            <ChatBubbleOutlineOutlined sx={{ fontSize: 22, color: 'text.secondary' }} />
            <Typography variant="subtitle2" sx={{ mt: 1, color: 'text.primary' }}>
              {comments.length === 0
                ? 'No comments yet'
                : filter === 'open'
                  ? 'All caught up'
                  : 'No resolved comments'}
            </Typography>
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: 'block', mt: 0.5, maxWidth: 256, mx: 'auto', lineHeight: 1.6 }}
            >
              {comments.length === 0
                ? 'Start a discussion below. Owners, editors, and viewers can all leave notes.'
                : filter === 'open'
                  ? 'Every comment on this document has been resolved.'
                  : 'Resolved threads will appear here for reference.'}
            </Typography>
          </Paper>
        ) : (
          <Stack component="ul" spacing={1.5} sx={{ listStyle: 'none', m: 0, p: 0 }}>
            {filteredComments.map((row) => {
              const author = profiles[row.author_id];
              const authorName = author?.full_name ?? 'Team member';
              const resolver = row.resolved_by ? profiles[row.resolved_by] : undefined;
              const canToggleResolve =
                userRole === 'owner' ||
                userRole === 'editor' ||
                row.author_id === currentUserId;
              const canDelete = userRole === 'owner' || row.author_id === currentUserId;
              const isBusy = busyId === row.id;

              return (
                <Paper
                  key={row.id}
                  component="li"
                  variant="outlined"
                  sx={{
                    p: 1.75,
                    borderRadius: '12px',
                    bgcolor: row.resolved ? 'background.default' : 'background.paper',
                  }}
                >
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
                    <Stack direction="row" spacing={1} sx={{ minWidth: 0, flex: 1, alignItems: 'center' }}>
                      <Avatar name={authorName} color={author?.avatar_color} size="sm" />
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography variant="caption" noWrap sx={{ display: 'block', fontWeight: 600, color: 'text.primary', lineHeight: 1.3 }}>
                          {authorName}
                        </Typography>
                        <Typography
                          component="time"
                          variant="caption"
                          color="text.secondary"
                          dateTime={row.created_at}
                          title={new Date(row.created_at).toLocaleString()}
                          sx={{ display: 'block', fontSize: '0.6875rem', lineHeight: 1.3 }}
                        >
                          {formatRelativeTime(row.created_at)}
                        </Typography>
                      </Box>
                    </Stack>

                    {row.resolved && (
                      <Chip
                        size="small"
                        icon={<CheckCircleOutlined sx={{ fontSize: 14 }} />}
                        label="Resolved"
                        sx={{
                          height: 22,
                          flexShrink: 0,
                          bgcolor: 'success.light',
                          color: 'success.main',
                          '& .MuiChip-icon': { color: 'success.main', ml: 0.75 },
                          '& .MuiChip-label': { px: 0.75, fontSize: '0.6875rem' },
                        }}
                      />
                    )}
                  </Stack>

                  <Typography
                    variant="body2"
                    sx={{
                      mt: 1.25,
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                      lineHeight: 1.6,
                      color: 'text.primary',
                    }}
                  >
                    {row.body}
                  </Typography>

                  {row.resolved && (resolver || row.resolved_at) && (
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ display: 'block', mt: 1, fontSize: '0.6875rem' }}
                    >
                      {resolver ? `Resolved by ${resolver.full_name}` : 'Resolved'}
                      {row.resolved_at ? ` · ${formatRelativeTime(row.resolved_at)}` : ''}
                    </Typography>
                  )}

                  {(canToggleResolve || canDelete) && (
                    <>
                      <Divider sx={{ mt: 1.5, mb: 1 }} />
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                        {canToggleResolve ? (
                          <Button
                            type="button"
                            size="small"
                            color="inherit"
                            disabled={isBusy}
                            onClick={() => void handleToggleResolve(row)}
                            startIcon={
                              isBusy ? (
                                <CircularProgress size={12} color="inherit" />
                              ) : row.resolved ? (
                                <ReplayOutlined sx={{ fontSize: 15 }} />
                              ) : (
                                <CheckOutlined sx={{ fontSize: 15 }} />
                              )
                            }
                            sx={{
                              px: 1,
                              minWidth: 0,
                              fontSize: '0.75rem',
                              color: 'text.secondary',
                              '&:hover': { bgcolor: '#F2F0EB', color: 'text.primary' },
                            }}
                          >
                            {row.resolved
                              ? isBusy
                                ? 'Reopening…'
                                : 'Reopen'
                              : isBusy
                                ? 'Resolving…'
                                : 'Resolve'}
                          </Button>
                        ) : (
                          <Box component="span" />
                        )}

                        {canDelete && (
                          <Button
                            type="button"
                            size="small"
                            color="inherit"
                            disabled={isBusy}
                            onClick={() => void handleDelete(row)}
                            aria-label={`Delete comment by ${authorName}`}
                            startIcon={<DeleteOutlineOutlined sx={{ fontSize: 15 }} />}
                            sx={{
                              px: 1,
                              minWidth: 0,
                              fontSize: '0.75rem',
                              color: 'text.secondary',
                              '&:hover': { bgcolor: 'error.light', color: 'error.main' },
                            }}
                          >
                            Delete
                          </Button>
                        )}
                      </Stack>
                    </>
                  )}
                </Paper>
              );
            })}
          </Stack>
        )}
      </Box>

      <Divider />

      {/* Composer */}
      <Box
        component="footer"
        sx={{
          flexShrink: 0,
          bgcolor: 'background.default',
          px: 2.5,
          py: 2,
        }}
      >
        <Box component="form" onSubmit={(e) => void handleSubmit(e)}>
          <Typography
            component="label"
            htmlFor={textareaId}
            variant="caption"
            sx={{ display: 'block', fontWeight: 600, color: 'text.secondary', mb: 0.75 }}
          >
            Add a comment
          </Typography>
          <TextField
            id={textareaId}
            name="comment"
            multiline
            rows={3}
            fullWidth
            size="small"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                (e.metaKey || e.ctrlKey) &&
                !(e.nativeEvent.isComposing || e.keyCode === 229)
              ) {
                e.preventDefault();
                const form = e.currentTarget.closest('form');
                form?.requestSubmit();
              }
            }}
            placeholder="Leave feedback, questions, or follow-up items…"
            slotProps={{
              htmlInput: {
                maxLength: MAX_COMMENT_LENGTH,
                'aria-describedby': showCounter ? counterId : undefined,
              },
            }}
            sx={{
              '& .MuiInputBase-input': {
                fontSize: '0.875rem',
                lineHeight: 1.55,
                resize: 'none',
              },
            }}
          />
          <Stack
            direction="row"
            spacing={1.5}
            sx={{ mt: 1.25, alignItems: 'center', justifyContent: 'space-between' }}
          >
            {showCounter ? (
              <Typography
                id={counterId}
                variant="caption"
                sx={{
                  fontVariantNumeric: 'tabular-nums',
                  fontWeight: charsLeft <= 100 ? 600 : 400,
                  color:
                    charsLeft <= 0
                      ? 'error.main'
                      : charsLeft <= 100
                        ? 'warning.main'
                        : 'text.secondary',
                }}
              >
                {body.length} / {MAX_COMMENT_LENGTH}
              </Typography>
            ) : (
              <Typography variant="caption" color="text.secondary">
                Press{' '}
                <Box component="kbd" sx={{ fontFamily: 'inherit', fontWeight: 600 }}>
                  Ctrl/⌘+Enter
                </Box>{' '}
                to post
              </Typography>
            )}
            <Button
              type="submit"
              variant="contained"
              size="small"
              disabled={submitting || trimmedLength === 0}
              startIcon={
                submitting ? (
                  <CircularProgress size={13} color="inherit" />
                ) : (
                  <SendOutlined sx={{ fontSize: 15 }} />
                )
              }
              sx={{ flexShrink: 0, py: 0.75 }}
            >
              {submitting ? 'Posting…' : 'Post comment'}
            </Button>
          </Stack>
        </Box>
      </Box>
    </Drawer>
  );
}
