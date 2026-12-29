import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { JSONContent } from '@tiptap/core';
import CloseOutlined from '@mui/icons-material/CloseOutlined';
import HistoryOutlined from '@mui/icons-material/HistoryOutlined';
import RestoreOutlined from '@mui/icons-material/RestoreOutlined';
import SaveOutlined from '@mui/icons-material/SaveOutlined';
import VisibilityOffOutlined from '@mui/icons-material/VisibilityOffOutlined';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Collapse from '@mui/material/Collapse';
import Divider from '@mui/material/Divider';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { fetchProfilesDirectory } from '../lib/cache';
import { formatRelativeTime } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { DocumentVersionRow, ProfileRow, ProseMirrorDoc } from '../types/database';
import { Avatar } from './Avatar';

type AuthorSummary = Pick<ProfileRow, 'id' | 'full_name' | 'avatar_color'>;

interface SnapshotEntry extends DocumentVersionRow {
  author: AuthorSummary | null;
}

interface VersionHistoryDrawerProps {
  open: boolean;
  documentId: string;
  currentVersion: number;
  canEdit: boolean;
  onClose: () => void;
  onRestore: (snapshot: {
    title: string;
    content: ProseMirrorDoc;
    version: number;
  }) => Promise<void>;
}

const MAX_PREVIEW_LINES = 80;

function extractInlineText(nodes?: JSONContent[]): string {
  if (!nodes || nodes.length === 0) return '';
  return nodes
    .map((node) => {
      if (node.type === 'text') return node.text ?? '';
      if (node.type === 'hardBreak') return ' ';
      return extractInlineText(node.content);
    })
    .join('');
}

function collectNodeLines(node: JSONContent, lines: string[], depth = 0): void {
  const indent = '  '.repeat(depth);

  switch (node.type) {
    case 'doc': {
      for (const child of node.content ?? []) {
        collectNodeLines(child, lines, depth);
      }
      return;
    }
    case 'heading': {
      const text = extractInlineText(node.content).trim();
      if (text) lines.push(`${indent}${text}`);
      return;
    }
    case 'paragraph': {
      const text = extractInlineText(node.content).trim();
      if (text) lines.push(`${indent}${text}`);
      return;
    }
    case 'bulletList': {
      for (const item of node.content ?? []) {
        collectListItemLines(item, '•', lines, depth);
      }
      return;
    }
    case 'orderedList': {
      (node.content ?? []).forEach((item, index) => {
        collectListItemLines(item, `${index + 1}.`, lines, depth);
      });
      return;
    }
    case 'blockquote': {
      const nested: string[] = [];
      for (const child of node.content ?? []) {
        collectNodeLines(child, nested, 0);
      }
      for (const line of nested) {
        lines.push(`${indent}> ${line}`);
      }
      return;
    }
    case 'codeBlock': {
      const raw = (node.content ?? []).map((n) => n.text ?? '').join('');
      for (const line of raw.split(/\r?\n/)) {
        if (line.trim()) lines.push(`${indent}${line}`);
      }
      return;
    }
    case 'horizontalRule': {
      lines.push(`${indent}———`);
      return;
    }
    default: {
      if (node.content && node.content.length > 0) {
        for (const child of node.content) {
          collectNodeLines(child, lines, depth);
        }
      } else {
        const text = (node.text ?? '').trim();
        if (text) lines.push(`${indent}${text}`);
      }
    }
  }
}

function collectListItemLines(
  item: JSONContent,
  marker: string,
  lines: string[],
  depth: number,
): void {
  const indent = '  '.repeat(depth);
  const children = item.content ?? [];
  let wroteFirst = false;

  for (const child of children) {
    if (child.type === 'paragraph') {
      const text = extractInlineText(child.content).trim();
      if (text) {
        lines.push(wroteFirst ? `${indent}  ${text}` : `${indent}${marker} ${text}`);
        wroteFirst = true;
      }
    } else if (child.type === 'bulletList' || child.type === 'orderedList') {
      collectNodeLines(child, lines, depth + 1);
    } else {
      collectNodeLines(child, lines, depth + (wroteFirst ? 1 : 0));
      wroteFirst = true;
    }
  }
}

function getPreviewSummary(doc: ProseMirrorDoc): { lines: string[]; truncated: number } {
  const allLines: string[] = [];
  collectNodeLines(doc, allLines);
  if (allLines.length <= MAX_PREVIEW_LINES) {
    return { lines: allLines, truncated: 0 };
  }
  return {
    lines: allLines.slice(0, MAX_PREVIEW_LINES),
    truncated: allLines.length - MAX_PREVIEW_LINES,
  };
}

export function VersionHistoryDrawer({
  open,
  documentId,
  currentVersion,
  canEdit,
  onClose,
  onRestore,
}: VersionHistoryDrawerProps) {
  const loadSeqRef = useRef(0);
  const titleId = useId();
  const noteInputId = useId();

  const [snapshots, setSnapshots] = useState<SnapshotEntry[]>([]);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [savingSnapshot, setSavingSnapshot] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadSnapshots = useCallback(async () => {
    if (!supabase || !open) return;
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);

    try {
      const [{ data: versionRows, error: versionErr }, profileRows] = await Promise.all([
        supabase
          .from('document_versions')
          .select('id, document_id, version, title, content, note, created_by, created_at')
          .eq('document_id', documentId)
          .order('version', { ascending: false })
          .limit(100),
        fetchProfilesDirectory(),
      ]);

      if (seq !== loadSeqRef.current) return;
      if (versionErr) throw versionErr;

      const profilesById = new Map<string, AuthorSummary>(
        (profileRows ?? []).map((p) => [p.id, p]),
      );
      const mapped: SnapshotEntry[] = (versionRows ?? []).map((row) => ({
        ...row,
        author: row.created_by ? (profilesById.get(row.created_by) ?? null) : null,
      }));

      setSnapshots(mapped);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Could not load version history.');
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [documentId, open]);

  useEffect(() => {
    loadSeqRef.current += 1;
    setSnapshots([]);
    setNote('');
    setExpandedId(null);
    setLoading(false);
    setRestoringId(null);
    setSavingSnapshot(false);
    setNotice(null);
    setError(null);
  }, [documentId, open]);

  useEffect(() => {
    if (!open) return;
    void loadSnapshots();
  }, [loadSnapshots, open]);

  const handleSaveSnapshot = async () => {
    if (!supabase || !canEdit || savingSnapshot) return;
    setSavingSnapshot(true);
    setError(null);
    setNotice(null);

    try {
      const trimmedNote = note.trim();
      const { data: snapshotId, error: rpcErr } = await supabase.rpc('create_document_snapshot', {
        p_doc_id: documentId,
        p_note: trimmedNote || null,
      });

      if (rpcErr) throw rpcErr;

      const existing = snapshotId ? snapshots.find((s) => s.id === snapshotId) : undefined;
      if (existing) {
        setNotice(`Snapshot for v${existing.version} already exists.`);
      } else {
        setNote('');
        setNotice('Saved a new snapshot.');
      }
      await loadSnapshots();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save snapshot.');
    } finally {
      setSavingSnapshot(false);
    }
  };

  const handleRestore = async (row: SnapshotEntry) => {
    if (!canEdit || restoringId !== null) return;
    setRestoringId(row.id);
    setError(null);
    setNotice(null);

    try {
      await onRestore({
        title: row.title,
        content: row.content,
        version: row.version,
      });
      setNotice(`Restored snapshot v${row.version}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore snapshot.');
    } finally {
      setRestoringId(null);
    }
  };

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
      <Box component="header" sx={{ flexShrink: 0, px: 2.5, py: 2 }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <HistoryOutlined fontSize="small" sx={{ color: 'primary.main', flexShrink: 0 }} />
              <Typography id={titleId} variant="h6" component="h2" sx={{ fontSize: '1.05rem', lineHeight: 1.3 }}>
                Version history
              </Typography>
            </Stack>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
              Current version:{' '}
              <Box component="span" sx={{ fontWeight: 600, color: 'text.primary' }}>
                v{currentVersion}
              </Box>
            </Typography>
          </Box>
          <Tooltip title="Close">
            <IconButton
              aria-label="Close version history"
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
      </Box>

      <Divider />

      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          px: 2.5,
          py: 2,
        }}
      >
        {canEdit && (
          <Paper
            variant="outlined"
            sx={{
              mb: 2.5,
              p: 1.75,
              borderRadius: '12px',
              bgcolor: 'background.default',
            }}
          >
            <Box
              component="form"
              onSubmit={(e) => {
                e.preventDefault();
                void handleSaveSnapshot();
              }}
            >
              <Typography
                component="label"
                htmlFor={noteInputId}
                variant="caption"
                sx={{ display: 'block', fontWeight: 600, color: 'text.secondary', mb: 1 }}
              >
                Save snapshot
              </Typography>
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1}
                sx={{ alignItems: { xs: 'stretch', sm: 'center' } }}
              >
                <TextField
                  id={noteInputId}
                  name="snapshotNote"
                  type="text"
                  size="small"
                  fullWidth
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) {
                      e.preventDefault();
                    }
                  }}
                  placeholder="Optional note…"
                  slotProps={{ htmlInput: { maxLength: 120, autoComplete: 'off' } }}
                  sx={{ minWidth: 0, flex: 1 }}
                />
                <Button
                  type="submit"
                  variant="contained"
                  size="small"
                  disabled={savingSnapshot || restoringId !== null}
                  startIcon={
                    savingSnapshot ? (
                      <CircularProgress size={13} color="inherit" />
                    ) : (
                      <SaveOutlined sx={{ fontSize: 16 }} />
                    )
                  }
                  sx={{ height: 40, flexShrink: 0, whiteSpace: 'nowrap' }}
                >
                  {savingSnapshot ? 'Saving…' : 'Save snapshot'}
                </Button>
              </Stack>
            </Box>
          </Paper>
        )}

        {error && (
          <Alert
            severity="error"
            role="alert"
            sx={{
              mb: 2,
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
              mb: 2,
              bgcolor: 'success.light',
              border: '1px solid #BBF7D0',
              color: 'success.main',
              '& .MuiAlert-message': { fontSize: '0.8125rem' },
            }}
          >
            {notice}
          </Alert>
        )}

        <Box>
          <Typography
            variant="overline"
            sx={{
              display: 'block',
              color: 'text.secondary',
              fontWeight: 600,
              letterSpacing: '0.06em',
              lineHeight: 1.5,
              mb: 1.25,
            }}
          >
            Saved snapshots
          </Typography>

          {loading && (
            <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', py: 2 }}>
              <CircularProgress size={16} />
              <Typography variant="caption" color="text.secondary">
                Loading snapshots…
              </Typography>
            </Stack>
          )}

          {!loading && snapshots.length === 0 && (
            <Paper
              variant="outlined"
              sx={{
                borderRadius: '12px',
                borderStyle: 'dashed',
                borderColor: '#D0CDC4',
                bgcolor: 'background.default',
                px: 2.5,
                py: 3.5,
                textAlign: 'center',
              }}
            >
              <Typography variant="subtitle2" sx={{ color: 'text.primary' }}>
                No snapshots yet
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5, lineHeight: 1.6 }}>
                {canEdit
                  ? 'Save a snapshot above to capture a named checkpoint you can restore anytime.'
                  : 'No snapshots have been saved for this document yet.'}
              </Typography>
            </Paper>
          )}

          {!loading && snapshots.length > 0 && (
            <Stack component="ul" spacing={1.25} sx={{ listStyle: 'none', m: 0, p: 0 }}>
              {snapshots.map((row) => {
                const isExpanded = expandedId === row.id;
                const isRestoring = restoringId === row.id;
                const authorName = row.author?.full_name ?? 'Unknown author';
                const preview = isExpanded ? getPreviewSummary(row.content) : null;

                return (
                  <Paper
                    key={row.id}
                    component="li"
                    variant="outlined"
                    sx={{ p: 1.75, borderRadius: '12px', bgcolor: 'background.paper' }}
                  >
                    <Box sx={{ minWidth: 0 }}>
                      <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                        <Chip
                          size="small"
                          label={`v${row.version}`}
                          sx={{
                            height: 22,
                            bgcolor: 'primary.light',
                            color: 'primary.main',
                            '& .MuiChip-label': { px: 1, fontSize: '0.6875rem', fontWeight: 700 },
                          }}
                        />
                        <Typography variant="caption" color="text.secondary">
                          {formatRelativeTime(row.created_at)}
                        </Typography>
                      </Stack>
                      <Typography variant="body2" noWrap sx={{ mt: 0.75, fontWeight: 600, color: 'text.primary' }}>
                        {row.title}
                      </Typography>
                    </Box>

                    <Stack direction="row" spacing={1} sx={{ mt: 1, alignItems: 'center' }}>
                      {row.author ? (
                        <Avatar
                          name={row.author.full_name}
                          color={row.author.avatar_color}
                          size="sm"
                        />
                      ) : (
                        <Box
                          component="span"
                          aria-hidden="true"
                          sx={{
                            display: 'inline-flex',
                            width: 24,
                            height: 24,
                            flexShrink: 0,
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderRadius: '50%',
                            bgcolor: '#F2F0EB',
                            color: 'text.secondary',
                            fontSize: '0.625rem',
                            fontWeight: 700,
                          }}
                        >
                          ?
                        </Box>
                      )}
                      <Typography variant="caption" color="text.secondary" noWrap>
                        {authorName}
                      </Typography>
                    </Stack>

                    {row.note && (
                      <Box
                        sx={{
                          mt: 1.25,
                          px: 1.25,
                          py: 0.75,
                          borderRadius: '8px',
                          bgcolor: 'background.default',
                        }}
                      >
                        <Typography variant="caption" sx={{ color: 'text.primary', wordBreak: 'break-word' }}>
                          {row.note}
                        </Typography>
                      </Box>
                    )}

                    <Stack direction="row" spacing={1} useFlexGap sx={{ mt: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
                      <Button
                        type="button"
                        variant="outlined"
                        size="small"
                        aria-expanded={isExpanded}
                        onClick={() => setExpandedId(isExpanded ? null : row.id)}
                        startIcon={
                          isExpanded ? (
                            <VisibilityOffOutlined sx={{ fontSize: 15 }} />
                          ) : (
                            <VisibilityOutlined sx={{ fontSize: 15 }} />
                          )
                        }
                        sx={{
                          fontSize: '0.75rem',
                          borderColor: 'divider',
                          color: 'text.secondary',
                          py: 0.5,
                        }}
                      >
                        {isExpanded ? 'Hide preview' : 'Preview'}
                      </Button>

                      {canEdit && (
                        <Button
                          type="button"
                          variant="outlined"
                          size="small"
                          disabled={restoringId !== null || savingSnapshot}
                          onClick={() => void handleRestore(row)}
                          startIcon={
                            isRestoring ? (
                              <CircularProgress size={13} color="inherit" />
                            ) : (
                              <RestoreOutlined sx={{ fontSize: 16 }} />
                            )
                          }
                          sx={{
                            fontSize: '0.75rem',
                            py: 0.5,
                            '&:hover': {
                              bgcolor: 'primary.light',
                              borderColor: 'primary.main',
                              color: 'primary.main',
                            },
                          }}
                        >
                          {isRestoring ? 'Restoring…' : 'Restore'}
                        </Button>
                      )}
                    </Stack>

                    <Collapse in={isExpanded} unmountOnExit>
                      {preview && (
                        <Paper
                          variant="outlined"
                          sx={{
                            mt: 1.5,
                            maxHeight: 224,
                            overflowY: 'auto',
                            p: 1.5,
                            borderRadius: '8px',
                            bgcolor: 'background.default',
                          }}
                        >
                          {preview.lines.length === 0 ? (
                            <Typography variant="caption" color="text.secondary" sx={{ fontStyle: 'italic' }}>
                              Empty document snapshot.
                            </Typography>
                          ) : (
                            <Stack
                              spacing={0.75}
                              sx={{
                                whiteSpace: 'pre-wrap',
                                wordBreak: 'break-word',
                              }}
                            >
                              {preview.lines.map((line, index) => (
                                <Typography
                                  key={index}
                                  variant="caption"
                                  color="text.secondary"
                                  sx={{ lineHeight: 1.55 }}
                                >
                                  {line}
                                </Typography>
                              ))}
                              {preview.truncated > 0 && (
                                <Typography
                                  variant="caption"
                                  color="text.secondary"
                                  sx={{ pt: 0.5, fontStyle: 'italic' }}
                                >
                                  …and {preview.truncated} more line
                                  {preview.truncated === 1 ? '' : 's'}.
                                </Typography>
                              )}
                            </Stack>
                          )}
                        </Paper>
                      )}
                    </Collapse>
                  </Paper>
                );
              })}
            </Stack>
          )}

          {!loading && snapshots.length >= 100 && (
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: 'block', mt: 1.5, textAlign: 'center' }}
            >
              Showing the 100 most recent snapshots.
            </Typography>
          )}
        </Box>
      </Box>
    </Drawer>
  );
}
