import { Suspense, lazy, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import type { Editor } from '@tiptap/react';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Container from '@mui/material/Container';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import InputBase from '@mui/material/InputBase';
import Paper from '@mui/material/Paper';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined';
import ChatBubbleOutlineOutlinedIcon from '@mui/icons-material/ChatBubbleOutlineOutlined';
import CheckOutlinedIcon from '@mui/icons-material/CheckOutlined';
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined';
import CloudOffOutlinedIcon from '@mui/icons-material/CloudOffOutlined';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import ReportProblemOutlinedIcon from '@mui/icons-material/ReportProblemOutlined';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import ShareOutlinedIcon from '@mui/icons-material/ShareOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import { AppHeader } from '../components/AppHeader';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EditorToolbar } from '../components/EditorToolbar';
import { PresenceAvatars } from '../components/PresenceAvatars';
import { RichTextEditor } from '../components/RichTextEditor';
import { useAuth } from '../contexts/AuthContext';
import { useDocumentPresence } from '../hooks/useDocumentPresence';
import { dashboardListCache } from '../lib/cache';
import { docToMarkdown, downloadMarkdownFile } from '../lib/exportMarkdown';
import { formatRelativeTime, getDocumentStats, isUuid } from '../lib/format';
import { SaveCoordinator, type SaveResult, type SaveSnapshot } from '../lib/saveCoordinator';
import { supabase } from '../lib/supabase';
import type { DocumentRole, DocumentRow, ProfileRow, ProseMirrorDoc } from '../types/database';

const ShareDialog = lazy(() =>
  import('../components/ShareDialog').then((m) => ({ default: m.ShareDialog })),
);
const CommentsDrawer = lazy(() =>
  import('../components/CommentsDrawer').then((m) => ({ default: m.CommentsDrawer })),
);
const VersionHistoryDrawer = lazy(() =>
  import('../components/VersionHistoryDrawer').then((m) => ({ default: m.VersionHistoryDrawer })),
);

interface LoadedDocumentState {
  doc: DocumentRow;
  owner: ProfileRow;
  role: DocumentRole;
  shareCount: number;
}

function friendlySaveError(code: string | undefined, message: string): string {
  if (code === '23514' || message.includes('octet_length')) {
    return 'Document exceeds the 5 MB content limit. Trim some content and save again.';
  }
  if (code === '22P05') {
    return 'Document contains unsupported control characters that could not be saved.';
  }
  return message;
}

const barBtnSx = {
  fontSize: '0.75rem',
  fontWeight: 600,
  minHeight: 30,
  px: 1.25,
  py: 0.375,
  borderRadius: '8px',
  '& .MuiButton-startIcon': { mr: 0.625 },
} as const;

const responsiveBarBtnSx = {
  ...barBtnSx,
  minWidth: { xs: 34, md: 'auto' },
  px: { xs: 1, md: 1.25 },
  '& .MuiButton-startIcon': { mr: { xs: 0, md: 0.625 } },
} as const;

const compactBarBtnSx = {
  ...barBtnSx,
  minWidth: { xs: 34, sm: 'auto' },
  px: { xs: 1, sm: 1.25 },
  '& .MuiButton-startIcon': { mr: { xs: 0, sm: 0.625 } },
} as const;

export function DocumentPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, profile } = useAuth();
  // Depend on userId (not user object ref) so silent TOKEN_REFRESHED events never reset the editor.
  const userId = user?.id ?? null;
  const editorDomId = useId();

  const [loaded, setLoaded] = useState<LoadedDocumentState | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [titleError, setTitleError] = useState<string | null>(null);
  const [content, setContent] = useState<ProseMirrorDoc | null>(null);
  const [contentResetKey, setContentResetKey] = useState(0);
  const [editorInstance, setEditorInstance] = useState<Editor | null>(null);

  const [saveSnapshot, setSaveSnapshot] = useState<SaveSnapshot>({
    status: 'saved',
    version: 1,
    lastSavedAt: null,
    errorMessage: null,
    latestConflictVersion: null,
    isDirty: false,
    hasAccessLost: false,
  });

  const [statusMessage, setStatusMessage] = useState('');
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const [shareOpen, setShareOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [openCommentsCount, setOpenCommentsCount] = useState(0);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [reloading, setReloading] = useState(false);

  const coordinatorRef = useRef<SaveCoordinator | null>(null);
  const activeLoadTokenRef = useRef(0);
  const titleRef = useRef(title);
  const contentRef = useRef<ProseMirrorDoc | null>(content);
  const lastSavedTitleRef = useRef('');

  titleRef.current = title;
  contentRef.current = content;

  const isOwner = loaded?.role === 'owner';
  const readonly = loaded?.role === 'viewer';
  const docStats = useMemo(() => getDocumentStats(content), [content]);

  const presenceParticipants = useDocumentPresence({
    documentId: loaded?.doc.id,
    user:
      loaded && profile
        ? {
            id: profile.id,
            fullName: profile.full_name,
            email: profile.email,
            avatarColor: profile.avatar_color,
            role: loaded.role,
          }
        : null,
    enabled: Boolean(loaded && profile && !notFound && !loadError),
  });

  const announce = useCallback((msg: string) => {
    setStatusMessage('');
    requestAnimationFrame(() => setStatusMessage(msg));
  }, []);

  const performServerSave = useCallback(
    async (req: {
      title: string;
      content: ProseMirrorDoc;
      expectedVersion: number;
    }): Promise<SaveResult> => {
      if (!supabase || !id) {
        return { status: 'error', message: 'Supabase client is unavailable.' };
      }

      const { data, error } = await supabase
        .from('documents')
        .update({
          title: req.title,
          content: req.content,
          version: req.expectedVersion + 1,
        })
        .eq('id', id)
        .eq('version', req.expectedVersion)
        .select('id, version, updated_at')
        .maybeSingle();

      if (error) {
        return { status: 'error', message: friendlySaveError(error.code, error.message) };
      }

      if (data) {
        lastSavedTitleRef.current = req.title;
        if (userId) dashboardListCache.invalidate(userId);
        return { status: 'ok', version: data.version, updatedAt: data.updated_at };
      }

      // 0 rows affected: distinguish stale version conflict vs revoked/downgraded access.
      const [{ data: checkRow, error: checkErr }, { data: shareRow, error: shareErr }] =
        await Promise.all([
          supabase.from('documents').select('id, owner_id, version').eq('id', id).maybeSingle(),
          userId
            ? supabase
                .from('document_shares')
                .select('role')
                .eq('document_id', id)
                .eq('user_id', userId)
                .maybeSingle()
            : Promise.resolve({ data: null, error: null }),
        ]);

      if (checkErr) {
        return { status: 'error', message: checkErr.message };
      }
      if (!checkRow) {
        return { status: 'access_lost' };
      }
      if (shareErr) {
        // Do not misclassify a transient permission-lookup error as a role downgrade.
        return {
          status: 'error',
          message: 'Could not verify your sharing permissions. Try saving again.',
        };
      }
      if (userId && checkRow.owner_id !== userId && shareRow?.role !== 'editor') {
        setLoaded((prev) => (prev ? { ...prev, role: 'viewer' } : prev));
        return { status: 'access_lost' };
      }
      return { status: 'conflict', latestVersion: checkRow.version };
    },
    [id, userId],
  );

  // Reset per-document transient UI state whenever navigating to a different doc id.
  useEffect(() => {
    const routeWarnings =
      ((location.state as { importWarnings?: string[] } | null)?.importWarnings ?? []).slice(0, 5);
    setImportWarnings(routeWarnings);
    setTitleError(null);
    setActionError(null);
    setShareOpen(false);
    setCommentsOpen(false);
    setHistoryOpen(false);
    setOpenCommentsCount(0);
    setDeleteOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const loadDocument = useCallback(async () => {
    if (!supabase || !userId || !id) return;
    const token = ++activeLoadTokenRef.current;

    coordinatorRef.current?.dispose();
    coordinatorRef.current = null;

    setLoading(true);
    setNotFound(false);
    setLoadError(null);

    // Avoid firing an unnecessary HTTP 400 (22P02) request for malformed route params.
    if (!isUuid(id)) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    try {
      const { data: doc, error: docErr } = await supabase
        .from('documents')
        .select('id, owner_id, title, content, version, source_type, created_at, updated_at')
        .eq('id', id)
        .maybeSingle();

      if (token !== activeLoadTokenRef.current) return;

      if (docErr) {
        if (docErr.code === '22P02') {
          setNotFound(true);
          return;
        }
        throw docErr;
      }

      if (!doc) {
        setNotFound(true);
        return;
      }

      const [
        { data: ownerProfile, error: ownerErr },
        { data: shareRows, error: sharesErr },
        { count: initialOpenComments, error: commentsCountErr },
      ] = await Promise.all([
        supabase
          .from('profiles')
          .select('id, email, full_name, avatar_color, created_at')
          .eq('id', doc.owner_id)
          .maybeSingle(),
        supabase.from('document_shares').select('id, user_id, role').eq('document_id', doc.id),
        supabase
          .from('document_comments')
          .select('id', { count: 'exact', head: true })
          .eq('document_id', doc.id)
          .eq('resolved', false),
      ]);

      if (token !== activeLoadTokenRef.current) return;
      if (ownerErr) throw ownerErr;
      if (sharesErr) throw sharesErr;
      if (commentsCountErr) {
        console.warn('Could not load open comment count:', commentsCountErr.message);
      }

      const owner: ProfileRow = ownerProfile ?? {
        id: doc.owner_id,
        email: '',
        full_name: 'Unknown owner',
        avatar_color: '#64748B',
        created_at: doc.created_at,
      };

      const docIsOwner = doc.owner_id === userId;
      const myShare = (shareRows ?? []).find((s) => s.user_id === userId);
      const role: DocumentRole = docIsOwner ? 'owner' : (myShare?.role ?? 'viewer');

      setLoaded({
        doc,
        owner,
        role,
        shareCount: (shareRows ?? []).length,
      });
      setOpenCommentsCount(commentsCountErr ? 0 : (initialOpenComments ?? 0));
      setTitle(doc.title);
      lastSavedTitleRef.current = doc.title;
      setContent(doc.content);
      setContentResetKey((k) => k + 1);

      coordinatorRef.current = new SaveCoordinator({
        initialVersion: doc.version,
        initialUpdatedAt: doc.updated_at,
        initialPayload: { title: doc.title, content: doc.content },
        readonly: role === 'viewer',
        debounceMs: 1200,
        saveFn: performServerSave,
        onStateChange: (snapshot) => {
          if (token === activeLoadTokenRef.current) setSaveSnapshot(snapshot);
        },
      });
    } catch (err) {
      if (token !== activeLoadTokenRef.current) return;
      setLoadError(err instanceof Error ? err.message : 'Failed to load document.');
    } finally {
      if (token === activeLoadTokenRef.current) setLoading(false);
    }
  }, [id, performServerSave, userId]);

  useEffect(() => {
    void loadDocument();
    return () => {
      activeLoadTokenRef.current += 1;
      coordinatorRef.current?.dispose();
      coordinatorRef.current = null;
    };
  }, [loadDocument]);

  // Warn before closing or refreshing the tab with unsaved or conflicted work.
  useEffect(() => {
    const hasUnsaved =
      saveSnapshot.isDirty || saveSnapshot.status === 'saving' || saveSnapshot.status === 'conflict';
    if (!hasUnsaved) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [saveSnapshot.isDirty, saveSnapshot.status]);

  const flushAndAnnounce = useCallback(async () => {
    const coordinator = coordinatorRef.current;
    if (!coordinator || readonly) return;
    if (!titleRef.current.trim()) {
      setTitleError('Title cannot be empty.');
      announce('Cannot save with an empty title');
      return;
    }

    await coordinator.flush();
    const after = coordinator.getSnapshot();
    if (after.status === 'saved') {
      announce('Document saved');
    } else if (after.status === 'conflict') {
      announce(
        after.hasAccessLost
          ? 'Access changed — unable to save'
          : 'Save conflict — document changed elsewhere',
      );
    } else if (after.status === 'error') {
      announce(`Save failed: ${after.errorMessage ?? 'unknown error'}`);
    }
  }, [announce, readonly]);

  // Global Cmd/Ctrl+S manual save shortcut.
  useEffect(() => {
    if (readonly) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void flushAndAnnounce();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [flushAndAnnounce, readonly]);

  const handleBeforeLeave = useCallback(() => {
    const unsaved =
      saveSnapshot.isDirty || saveSnapshot.status === 'saving' || saveSnapshot.status === 'conflict';
    if (!unsaved) return true;
    return window.confirm('You have unsaved changes. Leave this document anyway?');
  }, [saveSnapshot.isDirty, saveSnapshot.status]);

  const handleTitleChange = (nextTitle: string) => {
    setTitle(nextTitle);
    const trimmed = nextTitle.trim();
    if (!trimmed) {
      setTitleError('Title cannot be empty.');
      return;
    }
    setTitleError(null);
    if (contentRef.current) {
      coordinatorRef.current?.schedule({ title: trimmed, content: contentRef.current });
    }
  };

  const handleContentChange = useCallback((nextDoc: ProseMirrorDoc) => {
    setContent(nextDoc);
    const safeTitle = titleRef.current.trim() || lastSavedTitleRef.current || 'Untitled Document';
    coordinatorRef.current?.schedule({ title: safeTitle, content: nextDoc });
  }, []);

  const handleReloadLatest = async () => {
    if (!supabase || !id || reloading) return;
    const token = activeLoadTokenRef.current;
    setReloading(true);
    setActionError(null);
    try {
      const [{ data: doc, error }, { data: shareRows, error: sharesErr }] = await Promise.all([
        supabase
          .from('documents')
          .select('id, owner_id, title, content, version, source_type, created_at, updated_at')
          .eq('id', id)
          .maybeSingle(),
        supabase.from('document_shares').select('id, user_id, role').eq('document_id', id),
      ]);
      if (token !== activeLoadTokenRef.current) return;
      if (error) throw error;
      if (!doc) {
        setNotFound(true);
        return;
      }
      if (sharesErr) throw sharesErr;

      const docIsOwner = doc.owner_id === userId;
      const myShare = (shareRows ?? []).find((s) => s.user_id === userId);
      const nextRole: DocumentRole = docIsOwner ? 'owner' : (myShare?.role ?? 'viewer');

      setLoaded((prev) =>
        prev
          ? {
              ...prev,
              doc,
              role: nextRole,
              shareCount: (shareRows ?? []).length,
            }
          : prev,
      );
      setTitle(doc.title);
      lastSavedTitleRef.current = doc.title;
      setTitleError(null);
      setContent(doc.content);
      setContentResetKey((k) => k + 1);
      coordinatorRef.current?.setReadonly(nextRole === 'viewer');
      coordinatorRef.current?.resetFromServer(doc.version, doc.updated_at, {
        title: doc.title,
        content: doc.content,
      });
      announce(
        nextRole === 'viewer'
          ? 'Reloaded latest version (now view only)'
          : 'Reloaded latest version from server',
      );
    } catch (err) {
      if (token !== activeLoadTokenRef.current) return;
      const message = err instanceof Error ? err.message : 'Failed to reload document';
      setActionError(message);
      announce(message);
    } finally {
      if (token === activeLoadTokenRef.current) setReloading(false);
    }
  };

  const handleCopyDraft = async () => {
    const draft = coordinatorRef.current?.getLatestDraft();
    const doc = draft?.content ?? content;
    if (!doc) return;
    try {
      await navigator.clipboard.writeText(docToMarkdown(doc));
      announce('Draft copied as Markdown');
    } catch {
      announce('Could not copy to clipboard');
    }
  };

  const handleExportMarkdown = () => {
    const draft = coordinatorRef.current?.getLatestDraft();
    const doc = draft?.content ?? content;
    if (!doc) return;
    downloadMarkdownFile(title.trim() || 'Untitled Document', doc);
    announce('Exported Markdown file');
  };

  const handleRestoreVersion = async (snapshot: {
    title: string;
    content: ProseMirrorDoc;
    version: number;
  }) => {
    if (!supabase || !id || readonly) return;

    const coordinator = coordinatorRef.current;
    const preSnapshot = coordinator?.getSnapshot();
    if (preSnapshot?.status === 'conflict' || preSnapshot?.hasAccessLost) {
      throw new Error(
        preSnapshot.hasAccessLost
          ? 'You no longer have access to restore this document.'
          : 'This document changed in another session. Reload the latest version before restoring.',
      );
    }

    // Ensure pending local changes are flushed and snapshotted before restoring.
    if (coordinator && coordinator.getSnapshot().isDirty) {
      await coordinator.flush();
      const postFlush = coordinator.getSnapshot();
      if (postFlush.status === 'conflict' || postFlush.status === 'error' || postFlush.hasAccessLost) {
        throw new Error(postFlush.errorMessage ?? 'Save your pending changes before restoring.');
      }
    }
    const baseVersion = coordinator?.getSnapshot().version ?? saveSnapshot.version;

    // Save a safety snapshot of current persisted state before overwriting.
    const { error: snapErr } = await supabase.rpc('create_document_snapshot', {
      p_doc_id: id,
      p_note: `Before restoring v${snapshot.version}`,
    });
    if (snapErr) {
      throw new Error(`Could not save backup snapshot before restoring: ${snapErr.message}`);
    }

    const { data, error } = await supabase
      .from('documents')
      .update({
        title: snapshot.title,
        content: snapshot.content,
        version: baseVersion + 1,
      })
      .eq('id', id)
      .eq('version', baseVersion)
      .select('id, version, updated_at')
      .maybeSingle();

    if (error) {
      throw new Error(friendlySaveError(error.code, error.message));
    }
    if (!data) {
      throw new Error('This document changed in another session. Reload the latest version first.');
    }

    setLoaded((prev) =>
      prev
        ? {
            ...prev,
            doc: {
              ...prev.doc,
              title: snapshot.title,
              content: snapshot.content,
              version: data.version,
              updated_at: data.updated_at,
            },
          }
        : prev,
    );
    setTitle(snapshot.title);
    lastSavedTitleRef.current = snapshot.title;
    setTitleError(null);
    setContent(snapshot.content);
    setContentResetKey((k) => k + 1);
    coordinator?.resetFromServer(data.version, data.updated_at, {
      title: snapshot.title,
      content: snapshot.content,
    });
    if (userId) dashboardListCache.invalidate(userId);
    setHistoryOpen(false);
    announce(`Restored version v${snapshot.version} as v${data.version}`);
  };

  const handleDelete = async () => {
    if (!supabase || !id || !isOwner) return;
    const deletedTitle = title.trim() || loaded?.doc.title || 'document';
    setDeleteBusy(true);
    setActionError(null);
    try {
      const { error } = await supabase.from('documents').delete().eq('id', id);
      if (error) throw error;
      coordinatorRef.current?.dispose();
      if (userId) dashboardListCache.invalidate(userId);
      navigate('/', { state: { statusMessage: `Deleted "${deletedTitle}".` } });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not delete document.');
      setDeleteOpen(false);
    } finally {
      setDeleteBusy(false);
    }
  };

  const renderStatusPill = () => {
    if (readonly && saveSnapshot.status !== 'conflict') {
      return (
        <Chip
          size="small"
          icon={<VisibilityOutlinedIcon aria-hidden="true" sx={{ fontSize: '16px !important' }} />}
          label="View only"
          sx={{
            height: 24,
            fontSize: '0.75rem',
            fontWeight: 500,
            bgcolor: '#F1F5F9',
            color: '#475569',
            '& .MuiChip-icon': { color: '#475569', ml: 0.75 },
          }}
        />
      );
    }
    switch (saveSnapshot.status) {
      case 'saving':
        return (
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', color: 'text.secondary' }}>
            <CircularProgress size={13} thickness={5} color="inherit" aria-hidden="true" />
            <Typography component="span" variant="caption" sx={{ fontWeight: 500, fontSize: '0.75rem' }}>
              Saving…
            </Typography>
          </Stack>
        );
      case 'dirty':
        return (
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', color: 'warning.main' }}>
            <Box
              component="span"
              aria-hidden="true"
              sx={{
                width: 8,
                height: 8,
                borderRadius: '999px',
                bgcolor: 'warning.main',
                flexShrink: 0,
              }}
            />
            <Typography component="span" variant="caption" sx={{ fontWeight: 500, fontSize: '0.75rem' }}>
              Unsaved changes
            </Typography>
          </Stack>
        );
      case 'conflict':
        return (
          <Chip
            size="small"
            icon={<WarningAmberOutlinedIcon aria-hidden="true" sx={{ fontSize: '16px !important' }} />}
            label={saveSnapshot.hasAccessLost ? 'Access lost' : 'Conflict'}
            sx={{
              height: 24,
              fontSize: '0.75rem',
              fontWeight: 500,
              bgcolor: 'warning.light',
              color: 'warning.main',
              '& .MuiChip-icon': { color: 'warning.main', ml: 0.75 },
            }}
          />
        );
      case 'error':
        return (
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', color: 'error.main' }}>
            <CloudOffOutlinedIcon aria-hidden="true" sx={{ fontSize: 16 }} />
            <Typography component="span" variant="caption" sx={{ fontWeight: 500, fontSize: '0.75rem' }}>
              Save failed
            </Typography>
          </Stack>
        );
      default:
        return (
          <Stack direction="row" spacing={0.625} sx={{ alignItems: 'center', color: 'success.main' }}>
            <CheckOutlinedIcon aria-hidden="true" sx={{ fontSize: 16 }} />
            <Typography component="span" variant="caption" sx={{ fontWeight: 500, fontSize: '0.75rem' }}>
              Saved
              {saveSnapshot.lastSavedAt ? ` · ${formatRelativeTime(saveSnapshot.lastSavedAt)}` : ''}
            </Typography>
          </Stack>
        );
    }
  };

  if (loading) {
    return (
      <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
        <AppHeader />
        <Container
          component="main"
          maxWidth={false}
          sx={{ maxWidth: 944, px: { xs: 2, sm: 3 }, py: 6 }}
        >
          <Skeleton
            variant="rounded"
            width={288}
            height={36}
            sx={{ borderRadius: '8px', bgcolor: '#F2F0EB' }}
          />
          <Paper
            variant="outlined"
            elevation={0}
            sx={{
              mt: 3,
              borderRadius: '12px',
              border: '1px solid #E5E3DC',
              bgcolor: 'background.paper',
              p: { xs: 3, sm: 6 },
            }}
          >
            <Skeleton variant="text" width="55%" height={44} sx={{ bgcolor: '#F2F0EB' }} />
            <Divider sx={{ my: 2.5 }} />
            <Stack spacing={1.5}>
              <Skeleton variant="text" width="94%" height={24} sx={{ bgcolor: '#F2F0EB' }} />
              <Skeleton variant="text" width="88%" height={24} sx={{ bgcolor: '#F2F0EB' }} />
              <Skeleton variant="text" width="91%" height={24} sx={{ bgcolor: '#F2F0EB' }} />
              <Skeleton variant="text" width="64%" height={24} sx={{ bgcolor: '#F2F0EB' }} />
              <Skeleton
                variant="rounded"
                width="100%"
                height={200}
                sx={{ mt: 2, borderRadius: '10px', bgcolor: '#F2F0EB' }}
              />
            </Stack>
          </Paper>
        </Container>
      </Box>
    );
  }

  if (notFound || loadError || !loaded || !content) {
    return (
      <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
        <AppHeader />
        <Container
          component="main"
          maxWidth={false}
          sx={{ px: 2, py: 10, textAlign: 'center', maxWidth: 512 }}
        >
          <Box
            sx={{
              mx: 'auto',
              display: 'flex',
              width: 48,
              height: 48,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '999px',
              bgcolor: '#F2F0EB',
              color: 'text.secondary',
            }}
          >
            <ReportProblemOutlinedIcon aria-hidden="true" sx={{ fontSize: 20 }} />
          </Box>
          <Typography
            component="h1"
            variant="h6"
            sx={{ mt: 2, fontWeight: 700, letterSpacing: '-0.02em', color: 'text.primary' }}
          >
            {loadError ? 'Could not load document' : "Document not found or you don't have access"}
          </Typography>
          <Typography variant="body2" sx={{ mt: 1, color: 'text.secondary' }}>
            {loadError ??
              'It may have been deleted, or the owner has not shared it with your account.'}
          </Typography>
          <Button
            component={Link}
            to="/"
            variant="contained"
            startIcon={<ArrowBackOutlinedIcon aria-hidden="true" sx={{ fontSize: 18 }} />}
            sx={{ mt: 3, borderRadius: '8px', px: 2.25, py: 1 }}
          >
            Back to documents
          </Button>
        </Container>
      </Box>
    );
  }

  const saveDisabled =
    saveSnapshot.status === 'saving' ||
    saveSnapshot.status === 'conflict' ||
    saveSnapshot.hasAccessLost;

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
      <AppHeader
        onBeforeLeave={handleBeforeLeave}
        rightSlot={
          <Button
            component={Link}
            to="/"
            variant="text"
            size="small"
            onClick={(e) => {
              if (!handleBeforeLeave()) e.preventDefault();
            }}
            startIcon={<ArrowBackOutlinedIcon aria-hidden="true" sx={{ fontSize: 18 }} />}
            sx={{
              color: 'text.secondary',
              fontSize: '0.875rem',
              fontWeight: 500,
              minWidth: 'auto',
              px: 1,
              '&:hover': { color: 'text.primary', bgcolor: '#F2F0EB' },
              '& .MuiButton-startIcon': { mr: { xs: 0, sm: 0.75 } },
            }}
          >
            <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
              All docs
            </Box>
          </Button>
        }
      />

      {/* Sticky action + formatting bar */}
      <Box
        className="no-print"
        sx={{
          position: 'sticky',
          top: 56,
          zIndex: 10,
          borderBottom: '1px solid',
          borderColor: 'divider',
          bgcolor: 'background.paper',
        }}
      >
        <Container
          maxWidth={false}
          sx={{
            maxWidth: 1152,
            px: { xs: 2, sm: 3 },
            py: 1,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1.5,
          }}
        >
          <Stack
            direction="row"
            spacing={1.25}
            sx={{ minWidth: 0, alignItems: 'center', flexWrap: 'wrap' }}
          >
            {renderStatusPill()}
            {loaded.role === 'editor' && (
              <Chip
                size="small"
                label="Shared · Editor"
                sx={{
                  height: 20,
                  fontSize: '0.6875rem',
                  fontWeight: 600,
                  bgcolor: 'success.light',
                  color: 'success.main',
                }}
              />
            )}
            <Typography
              component="span"
              variant="caption"
              sx={{
                display: { xs: 'none', sm: 'inline' },
                fontSize: '0.6875rem',
                color: '#78716C',
              }}
            >
              v{saveSnapshot.version}
            </Typography>
          </Stack>

          <Stack
            direction="row"
            spacing={0.75}
            useFlexGap
            sx={{ flexWrap: 'wrap', alignItems: 'center' }}
          >
            <PresenceAvatars participants={presenceParticipants} />

            {!readonly && (
              <Tooltip title="Save (Ctrl/⌘S)" placement="bottom" enterDelay={350} disableInteractive>
                <Box component="span" sx={{ display: 'inline-flex' }}>
                  <Button
                    type="button"
                    variant="outlined"
                    size="small"
                    disabled={saveDisabled}
                    onClick={() => void flushAndAnnounce()}
                    startIcon={<SaveOutlinedIcon aria-hidden="true" sx={{ fontSize: 16 }} />}
                    sx={barBtnSx}
                  >
                    Save
                  </Button>
                </Box>
              </Tooltip>
            )}

            <Tooltip title="Comments" placement="bottom" enterDelay={350} disableInteractive>
              <Button
                type="button"
                variant="outlined"
                size="small"
                aria-label={
                  openCommentsCount > 0 ? `Open comments (${openCommentsCount})` : 'Open comments'
                }
                onClick={() => setCommentsOpen(true)}
                startIcon={
                  <ChatBubbleOutlineOutlinedIcon aria-hidden="true" sx={{ fontSize: 16 }} />
                }
                sx={responsiveBarBtnSx}
              >
                <Box component="span" sx={{ display: { xs: 'none', md: 'inline' } }}>
                  Comments
                </Box>
                {openCommentsCount > 0 && (
                  <Box
                    component="span"
                    sx={{
                      ml: { xs: 0.5, md: 0.75 },
                      borderRadius: '999px',
                      bgcolor: 'primary.light',
                      color: 'primary.main',
                      px: 0.75,
                      fontSize: '0.625rem',
                      fontWeight: 700,
                      lineHeight: 1.6,
                    }}
                  >
                    {openCommentsCount}
                  </Box>
                )}
              </Button>
            </Tooltip>

            <Tooltip title="Version history" placement="bottom" enterDelay={350} disableInteractive>
              <Button
                type="button"
                variant="outlined"
                size="small"
                aria-label="Open version history"
                onClick={() => setHistoryOpen(true)}
                startIcon={<HistoryOutlinedIcon aria-hidden="true" sx={{ fontSize: 16 }} />}
                sx={responsiveBarBtnSx}
              >
                <Box component="span" sx={{ display: { xs: 'none', md: 'inline' } }}>
                  History
                </Box>
              </Button>
            </Tooltip>

            <Tooltip
              title="Download as Markdown (.md)"
              placement="bottom"
              enterDelay={350}
              disableInteractive
            >
              <Button
                type="button"
                variant="outlined"
                size="small"
                onClick={handleExportMarkdown}
                startIcon={<DownloadOutlinedIcon aria-hidden="true" sx={{ fontSize: 16 }} />}
                sx={compactBarBtnSx}
              >
                <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                  Export .md
                </Box>
              </Button>
            </Tooltip>

            <Tooltip
              title="Print or Save as PDF"
              placement="bottom"
              enterDelay={350}
              disableInteractive
            >
              <Button
                type="button"
                variant="outlined"
                size="small"
                onClick={() => window.print()}
                startIcon={<PrintOutlinedIcon aria-hidden="true" sx={{ fontSize: 16 }} />}
                sx={compactBarBtnSx}
              >
                <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                  PDF
                </Box>
              </Button>
            </Tooltip>

            <Button
              type="button"
              variant="contained"
              size="small"
              onClick={() => setShareOpen(true)}
              startIcon={<ShareOutlinedIcon aria-hidden="true" sx={{ fontSize: 16 }} />}
              sx={{
                ...barBtnSx,
                px: 1.5,
              }}
            >
              <Box component="span">Share</Box>
              {loaded.shareCount > 0 && (
                <Box
                  component="span"
                  sx={{
                    ml: 0.75,
                    borderRadius: '999px',
                    bgcolor: 'rgba(255, 255, 255, 0.22)',
                    px: 0.75,
                    fontSize: '0.625rem',
                    fontWeight: 700,
                    lineHeight: 1.6,
                  }}
                >
                  {loaded.shareCount}
                </Box>
              )}
            </Button>

            {isOwner && (
              <Tooltip title="Delete document" placement="bottom" enterDelay={350} disableInteractive>
                <IconButton
                  type="button"
                  size="small"
                  aria-label="Delete document"
                  onClick={() => setDeleteOpen(true)}
                  sx={{
                    borderRadius: '8px',
                    color: '#78716C',
                    '&:hover': {
                      bgcolor: 'error.light',
                      color: 'error.main',
                    },
                  }}
                >
                  <DeleteOutlineOutlinedIcon aria-hidden="true" sx={{ fontSize: 18 }} />
                </IconButton>
              </Tooltip>
            )}
          </Stack>
        </Container>

        {!readonly && (
          <>
            <Divider />
            <Box sx={{ bgcolor: 'background.default' }}>
              <Container
                maxWidth={false}
                sx={{ maxWidth: 944, px: { xs: 1.5, sm: 3 }, py: 0.75 }}
              >
                <EditorToolbar
                  editor={editorInstance}
                  controlsId={editorDomId}
                  readonly={readonly}
                  onAnnounce={announce}
                />
              </Container>
            </Box>
          </>
        )}
      </Box>

      {/* Live status region kept outside toolbar (Modern Web Guidance) */}
      <p role="status" className="sr-only">
        {statusMessage}
      </p>

      <Container
        component="main"
        maxWidth={false}
        sx={{ maxWidth: 944, px: { xs: 2, sm: 3 }, py: { xs: 3, sm: 4 } }}
      >
        {/* Dismissible action error banner (e.g. failed delete) */}
        {actionError && (
          <Alert
            severity="error"
            className="no-print"
            action={
              <Tooltip title="Dismiss error" placement="left" enterDelay={350} disableInteractive>
                <IconButton
                  type="button"
                  size="small"
                  color="inherit"
                  aria-label="Dismiss error"
                  onClick={() => setActionError(null)}
                >
                  <CloseOutlinedIcon aria-hidden="true" sx={{ fontSize: 18 }} />
                </IconButton>
              </Tooltip>
            }
            sx={{
              mb: 2.5,
              borderRadius: '12px',
              border: '1px solid #FECACA',
              bgcolor: 'error.light',
              color: 'error.main',
            }}
          >
            {actionError}
          </Alert>
        )}

        {/* Read-only banner */}
        {readonly && (
          <Alert
            severity="info"
            icon={<VisibilityOutlinedIcon aria-hidden="true" sx={{ fontSize: 18, color: '#475569' }} />}
            className="no-print"
            sx={{
              mb: 2.5,
              borderRadius: '12px',
              border: '1px solid',
              borderColor: 'divider',
              bgcolor: '#F1F5F9',
              color: '#475569',
            }}
          >
            View only — shared by{' '}
            <Box component="strong" sx={{ fontWeight: 600 }}>
              {loaded.owner.full_name}
            </Box>
            . Ask the owner for Editor access to make changes.
          </Alert>
        )}

        {/* Import warning banner (non-fatal Mammoth / conversion warnings) */}
        {importWarnings.length > 0 && (
          <Alert
            severity="warning"
            className="no-print"
            action={
              <Tooltip
                title="Dismiss import notes"
                placement="left"
                enterDelay={350}
                disableInteractive
              >
                <IconButton
                  type="button"
                  size="small"
                  color="inherit"
                  aria-label="Dismiss import notes"
                  onClick={() => setImportWarnings([])}
                >
                  <CloseOutlinedIcon aria-hidden="true" sx={{ fontSize: 18 }} />
                </IconButton>
              </Tooltip>
            }
            sx={{
              mb: 2.5,
              borderRadius: '12px',
              border: '1px solid #FDE68A',
              bgcolor: 'warning.light',
              color: 'warning.main',
              fontSize: '0.75rem',
            }}
          >
            <AlertTitle sx={{ fontSize: '0.75rem', fontWeight: 600, mb: 0.5 }}>
              Imported with formatting notes:
            </AlertTitle>
            <Box component="ul" sx={{ m: 0, pl: 2.25 }}>
              {importWarnings.map((w, i) => (
                <Box component="li" key={i} sx={{ mb: 0.25 }}>
                  {w}
                </Box>
              ))}
            </Box>
          </Alert>
        )}

        {/* Optimistic locking conflict / access lost banner */}
        {saveSnapshot.status === 'conflict' && (
          <Alert
            severity="warning"
            icon={
              <WarningAmberOutlinedIcon
                aria-hidden="true"
                sx={{ fontSize: 18, color: 'warning.main' }}
              />
            }
            className="no-print"
            sx={{
              mb: 2.5,
              borderRadius: '12px',
              border: '1px solid #FCD34D',
              bgcolor: 'warning.light',
              color: 'warning.main',
            }}
          >
            <AlertTitle sx={{ fontSize: '0.875rem', fontWeight: 600, mb: 0.25 }}>
              {saveSnapshot.hasAccessLost
                ? 'Unable to save — access changed'
                : 'This document changed elsewhere'}
            </AlertTitle>
            <Typography variant="caption" sx={{ display: 'block', opacity: 0.92 }}>
              {saveSnapshot.errorMessage}
            </Typography>
            <Stack
              direction="row"
              spacing={1}
              useFlexGap
              sx={{ mt: 1.5, flexWrap: 'wrap', alignItems: 'center' }}
            >
              <Button
                type="button"
                variant="outlined"
                size="small"
                onClick={() => void handleCopyDraft()}
                startIcon={<ContentCopyOutlinedIcon aria-hidden="true" sx={{ fontSize: 16 }} />}
                sx={{
                  ...barBtnSx,
                  borderColor: '#FCD34D',
                  color: 'text.primary',
                  bgcolor: '#FFFFFF',
                  '&:hover': { bgcolor: '#FFFBEB', borderColor: '#F59E0B' },
                }}
              >
                Copy my draft
              </Button>
              <Button
                type="button"
                variant="outlined"
                size="small"
                onClick={handleExportMarkdown}
                startIcon={<DownloadOutlinedIcon aria-hidden="true" sx={{ fontSize: 16 }} />}
                sx={{
                  ...barBtnSx,
                  borderColor: '#FCD34D',
                  color: 'text.primary',
                  bgcolor: '#FFFFFF',
                  '&:hover': { bgcolor: '#FFFBEB', borderColor: '#F59E0B' },
                }}
              >
                Download .md
              </Button>
              {!saveSnapshot.hasAccessLost && (
                <Button
                  type="button"
                  variant="outlined"
                  size="small"
                  disabled={reloading}
                  onClick={() => void handleReloadLatest()}
                  startIcon={<RefreshOutlinedIcon aria-hidden="true" sx={{ fontSize: 16 }} />}
                  sx={{
                    ...barBtnSx,
                    borderColor: '#B45309',
                    color: 'warning.main',
                    bgcolor: '#FFFFFF',
                    '&:hover': { bgcolor: '#FEF3C7', borderColor: '#92400E' },
                  }}
                >
                  {reloading ? 'Reloading…' : 'Reload latest'}
                </Button>
              )}
            </Stack>
          </Alert>
        )}

        {/* Save error retry banner */}
        {saveSnapshot.status === 'error' && (
          <Alert
            severity="error"
            className="no-print"
            action={
              <Button
                type="button"
                variant="outlined"
                color="error"
                size="small"
                onClick={() => void flushAndAnnounce()}
                sx={{
                  ...barBtnSx,
                  borderColor: '#B91C1C',
                  color: 'error.main',
                  bgcolor: '#FFFFFF',
                  '&:hover': { bgcolor: '#FEE2E2', borderColor: '#991B1B' },
                }}
              >
                Retry save
              </Button>
            }
            sx={{
              mb: 2.5,
              borderRadius: '12px',
              border: '1px solid #FECACA',
              bgcolor: 'error.light',
              color: 'error.main',
              alignItems: 'center',
            }}
          >
            Could not save changes: {saveSnapshot.errorMessage}
          </Alert>
        )}

        {/* Paper editor surface */}
        <Paper
          component="article"
          variant="outlined"
          elevation={0}
          className="print-paper"
          sx={{
            mx: 'auto',
            maxWidth: 780,
            borderRadius: '12px',
            border: '1px solid #E5E3DC',
            bgcolor: 'background.paper',
            px: { xs: 3, sm: 6 },
            py: { xs: 4, sm: 5.5 },
          }}
        >
          {readonly ? (
            <Typography
              component="h1"
              className="print-title"
              sx={{
                mb: 3,
                borderBottom: '1px solid',
                borderColor: 'divider',
                pb: 2,
                fontSize: '1.875rem',
                fontWeight: 700,
                lineHeight: 1.2,
                letterSpacing: '-0.025em',
                color: 'text.primary',
              }}
            >
              {title}
            </Typography>
          ) : (
            <Box sx={{ mb: 3 }}>
              <label htmlFor="doc-title-input" className="sr-only">
                Document title
              </label>
              <InputBase
                id="doc-title-input"
                name="document-title"
                type="text"
                fullWidth
                value={title}
                onChange={(e) => handleTitleChange(e.target.value)}
                onBlur={() => {
                  if (!title.trim()) {
                    setTitle(lastSavedTitleRef.current || 'Untitled Document');
                    setTitleError(null);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    e.preventDefault();
                    editorInstance?.commands.focus('start');
                  }
                }}
                placeholder="Untitled Document"
                error={Boolean(titleError)}
                className="print-title"
                slotProps={{
                  input: {
                    maxLength: 200,
                    'aria-invalid': Boolean(titleError) || undefined,
                    'aria-describedby': titleError ? 'doc-title-error' : undefined,
                    sx: {
                      padding: 0,
                      fontSize: '1.875rem',
                      fontWeight: 700,
                      lineHeight: 1.2,
                      letterSpacing: '-0.025em',
                      color: 'text.primary',
                      '&::placeholder': {
                        color: '#78716C',
                        opacity: 1,
                      },
                    },
                  },
                }}
                sx={{
                  borderBottom: '1px solid',
                  borderColor: titleError ? 'error.main' : 'divider',
                  bgcolor: 'transparent',
                  pb: 2,
                  transition: 'border-color 140ms ease',
                  '&.Mui-focused': {
                    borderColor: titleError ? 'error.main' : 'primary.main',
                  },
                }}
              />
              {titleError && (
                <Typography
                  id="doc-title-error"
                  role="alert"
                  variant="caption"
                  sx={{ display: 'block', mt: 0.75, color: 'error.main' }}
                >
                  {titleError}
                </Typography>
              )}
            </Box>
          )}

          <RichTextEditor
            key={loaded.doc.id}
            id={editorDomId}
            initialContent={content}
            contentResetKey={contentResetKey}
            readonly={readonly}
            onReady={setEditorInstance}
            onChange={handleContentChange}
          />
        </Paper>

        {/* Subtle word count & reading time footer */}
        <Box
          className="no-print"
          sx={{
            mx: 'auto',
            mt: 1.5,
            maxWidth: 780,
            px: 0.5,
            display: 'flex',
            justifyContent: 'flex-end',
          }}
        >
          <Typography variant="caption" color="text.secondary">
            {docStats.words.toLocaleString()} {docStats.words === 1 ? 'word' : 'words'} ·{' '}
            {docStats.readingMinutes} min read
          </Typography>
        </Box>
      </Container>

      <Suspense fallback={null}>
        {shareOpen && (
          <ShareDialog
            open={shareOpen}
            documentId={loaded.doc.id}
            documentTitle={title.trim() || loaded.doc.title}
            owner={loaded.owner}
            isOwner={isOwner}
            onClose={() => setShareOpen(false)}
            onSharesChanged={(count) => {
              if (userId) dashboardListCache.invalidate(userId);
              setLoaded((prev) => (prev ? { ...prev, shareCount: count } : prev));
            }}
          />
        )}

        {userId && commentsOpen && (
          <CommentsDrawer
            open={commentsOpen}
            documentId={loaded.doc.id}
            currentUserId={userId}
            userRole={loaded.role}
            onClose={() => setCommentsOpen(false)}
            onOpenCountChange={setOpenCommentsCount}
          />
        )}

        {historyOpen && (
          <VersionHistoryDrawer
            open={historyOpen}
            documentId={loaded.doc.id}
            currentVersion={saveSnapshot.version}
            canEdit={!readonly}
            onClose={() => setHistoryOpen(false)}
            onRestore={handleRestoreVersion}
          />
        )}
      </Suspense>

      <ConfirmDialog
        open={deleteOpen}
        title="Delete document?"
        description={`"${title.trim() || loaded.doc.title}" and all sharing permissions for it will be permanently deleted.`}
        confirmLabel="Delete"
        destructive
        busy={deleteBusy}
        onConfirm={() => void handleDelete()}
        onCancel={() => {
          if (!deleteBusy) setDeleteOpen(false);
        }}
      />
    </Box>
  );
}
