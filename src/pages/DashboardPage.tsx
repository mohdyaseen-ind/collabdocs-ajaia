import { Fragment, Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardActionArea from '@mui/material/CardActionArea';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Divider from '@mui/material/Divider';
import FormControl from '@mui/material/FormControl';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import InputLabel from '@mui/material/InputLabel';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Select from '@mui/material/Select';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import Check from '@mui/icons-material/Check';
import Close from '@mui/icons-material/Close';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import DescriptionOutlined from '@mui/icons-material/DescriptionOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import NoteAddOutlined from '@mui/icons-material/NoteAddOutlined';
import PeopleOutlined from '@mui/icons-material/PeopleOutlined';
import Search from '@mui/icons-material/Search';
import ShareOutlined from '@mui/icons-material/ShareOutlined';
import { AppHeader } from '../components/AppHeader';
import { Avatar } from '../components/Avatar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ImportButton, ImportDropArea } from '../components/ImportDropzone';
import { useAuth } from '../contexts/AuthContext';
import {
  dashboardListCache,
  fetchProfilesDirectory,
  type CachedDashboardDocItem,
} from '../lib/cache';
import { formatRelativeTime, sanitizeDocTitle } from '../lib/format';
import { supabase } from '../lib/supabase';
import { EMPTY_DOC } from '../types/database';

const ShareDialog = lazy(() =>
  import('../components/ShareDialog').then((m) => ({ default: m.ShareDialog })),
);

type FilterTab = 'all' | 'owned' | 'shared';
type SortOrder = 'updated' | 'title';
type DashboardDocItem = CachedDashboardDocItem;
const MAX_DASHBOARD_DOCS = 100;

const SOURCE_LABELS: Record<string, string> = {
  txt: 'TXT',
  md: 'MD',
  docx: 'DOCX',
};

function renderRoleChip(role: DashboardDocItem['role']) {
  if (role === 'owner') {
    return (
      <Chip
        label="Owned"
        size="small"
        sx={{
          height: 22,
          bgcolor: 'primary.light',
          color: 'primary.main',
          fontSize: '0.6875rem',
          '& .MuiChip-label': { px: 1 },
        }}
      />
    );
  }
  if (role === 'editor') {
    return (
      <Chip
        label="Shared · Editor"
        size="small"
        sx={{
          height: 22,
          bgcolor: 'success.light',
          color: 'success.main',
          fontSize: '0.6875rem',
          '& .MuiChip-label': { px: 1 },
        }}
      />
    );
  }
  return (
    <Chip
      label="Shared · Viewer"
      size="small"
      sx={{
        height: 22,
        bgcolor: '#F1F5F9',
        color: '#475569',
        fontSize: '0.6875rem',
        '& .MuiChip-label': { px: 1 },
      }}
    />
  );
}

export function DashboardPage() {
  const { user, profile } = useAuth();
  const userId = user?.id ?? null;
  const location = useLocation();
  const navigate = useNavigate();

  const [items, setItems] = useState<DashboardDocItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterTab>('all');
  const [sortBy, setSortBy] = useState<SortOrder>('updated');
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  // Inline rename state
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);

  // Dialog state
  const [shareTarget, setShareTarget] = useState<DashboardDocItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DashboardDocItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const loadDocuments = useCallback(async (options?: { background?: boolean }) => {
    if (!supabase || !userId) return;
    if (!options?.background) setLoading(true);
    setError(null);

    try {
      const [{ data: docs, error: docsErr }, { data: shares, error: sharesErr }, profiles] =
        await Promise.all([
          supabase
            .from('documents')
            .select('id, owner_id, title, version, source_type, created_at, updated_at')
            .order('updated_at', { ascending: false })
            .limit(MAX_DASHBOARD_DOCS),
          supabase.from('document_shares').select('id, document_id, user_id, role, created_at'),
          fetchProfilesDirectory(),
        ]);

      if (docsErr) throw docsErr;
      if (sharesErr) throw sharesErr;

      const profilesById = new Map(profiles.map((p) => [p.id, p]));
      const sharesByDoc = new Map<string, typeof shares>();
      for (const share of shares ?? []) {
        const list = sharesByDoc.get(share.document_id) ?? [];
        list.push(share);
        sharesByDoc.set(share.document_id, list);
      }

      const mapped: DashboardDocItem[] = (docs ?? []).map((doc) => {
        const docShares = sharesByDoc.get(doc.id) ?? [];
        const isOwner = doc.owner_id === userId;
        const myShare = docShares.find((s) => s.user_id === userId);
        const ownerProfile = profilesById.get(doc.owner_id) ?? {
          id: doc.owner_id,
          email: '',
          full_name: 'Unknown owner',
          avatar_color: '#64748B',
          created_at: doc.created_at,
        };

        return {
          doc,
          owner: ownerProfile,
          role: isOwner ? 'owner' : (myShare?.role ?? 'viewer'),
          shareCount: docShares.length,
        };
      });

      dashboardListCache.set(userId, mapped);
      setItems(mapped);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load documents.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    const cached = dashboardListCache.getStale(userId);
    if (cached) {
      // Stale-while-revalidate: render cached metadata instantly and refresh quietly.
      setItems(cached.value);
      setLoading(false);
      void loadDocuments({ background: true });
    } else {
      void loadDocuments();
    }
  }, [loadDocuments, userId]);

  useEffect(() => {
    const incoming = (location.state as { statusMessage?: string } | null)?.statusMessage;
    if (!incoming) return;
    setBannerMessage(incoming);
    navigate(location.pathname, { replace: true, state: null });
  }, [location.pathname, location.state, navigate]);

  const handleCreate = async () => {
    if (!supabase || !user || creating) return;
    setCreating(true);
    setError(null);
    try {
      const { data, error: insertErr } = await supabase
        .from('documents')
        .insert({
          title: 'Untitled Document',
          content: EMPTY_DOC,
          source_type: 'created',
        })
        .select('id')
        .single();

      if (insertErr) {
        if (insertErr.code === '23514' || insertErr.message.includes('octet_length')) {
          throw new Error(
            'This file expanded past the 5 MB document content limit. Try a smaller file.',
          );
        }
        throw insertErr;
      }
      if (userId) dashboardListCache.invalidate(userId);
      navigate(`/doc/${data.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create document.');
    } finally {
      setCreating(false);
    }
  };

  const handleImportFile = async (file: File) => {
    if (!supabase || !user || importing) return;
    setImporting(true);
    setError(null);
    setStatusMessage('Parsing file…');

    try {
      const { parseImportFile } = await import('../lib/importFile');
      const parsed = await parseImportFile(file);
      const { data, error: insertErr } = await supabase
        .from('documents')
        .insert({
          title: parsed.title,
          content: parsed.content,
          source_type: parsed.sourceType,
        })
        .select('id')
        .single();

      if (insertErr) {
        if (insertErr.code === '23514' || insertErr.message.includes('octet_length')) {
          throw new Error(
            'This file expanded past the 5 MB document content limit. Try a smaller file.',
          );
        }
        throw insertErr;
      }
      if (userId) dashboardListCache.invalidate(userId);
      setStatusMessage(`Imported "${parsed.title}".`);
      navigate(`/doc/${data.id}`, {
        state: { importWarnings: parsed.warnings },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import file.');
      setStatusMessage('');
    } finally {
      setImporting(false);
    }
  };

  const commitRename = async (item: DashboardDocItem) => {
    if (!supabase || renameBusy) return;
    const trimmed = sanitizeDocTitle(renameDraft, { fallback: '', maxLength: 200 });
    if (!trimmed) {
      setError('Document title cannot be empty.');
      return;
    }
    if (trimmed === item.doc.title) {
      setRenamingId(null);
      return;
    }

    setRenameBusy(true);
    setError(null);
    try {
      const { data, error: updateErr } = await supabase
        .from('documents')
        .update({ title: trimmed, version: item.doc.version + 1 })
        .eq('id', item.doc.id)
        .eq('version', item.doc.version)
        .select('id, title, version, updated_at')
        .maybeSingle();

      if (updateErr) throw updateErr;
      if (!data) {
        setError('This document changed in another session. Refreshing list.');
        await loadDocuments();
      } else {
        setItems((prev) => {
          const next = prev
            .map((row) =>
              row.doc.id === item.doc.id
                ? {
                    ...row,
                    doc: {
                      ...row.doc,
                      title: data.title,
                      version: data.version,
                      updated_at: data.updated_at,
                    },
                  }
                : row,
            )
            .sort((a, b) => Date.parse(b.doc.updated_at) - Date.parse(a.doc.updated_at));
          if (userId) dashboardListCache.set(userId, next);
          return next;
        });
        setStatusMessage(`Renamed document to "${data.title}".`);
      }
      setRenamingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not rename document.');
    } finally {
      setRenameBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!supabase || !deleteTarget) return;
    setDeleteBusy(true);
    setError(null);
    try {
      const { error: delErr } = await supabase
        .from('documents')
        .delete()
        .eq('id', deleteTarget.doc.id);

      if (delErr) throw delErr;
      setItems((prev) => {
        const next = prev.filter((row) => row.doc.id !== deleteTarget.doc.id);
        if (userId) dashboardListCache.set(userId, next);
        return next;
      });
      setStatusMessage(`Deleted "${deleteTarget.doc.title}".`);
      setDeleteTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete document.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const counts = useMemo(() => {
    let owned = 0;
    let shared = 0;
    for (const item of items) {
      if (item.role === 'owner') owned += 1;
      else shared += 1;
    }
    return { all: items.length, owned, shared };
  }, [items]);

  const recentItems = useMemo(
    () =>
      [...items]
        .sort((a, b) => Date.parse(b.doc.updated_at) - Date.parse(a.doc.updated_at))
        .slice(0, 3),
    [items],
  );

  const filteredItems = useMemo(() => {
    const query = search.trim().toLowerCase();
    const matches = items.filter((item) => {
      if (filter === 'owned' && item.role !== 'owner') return false;
      if (filter === 'shared' && item.role === 'owner') return false;
      if (query && !item.doc.title.toLowerCase().includes(query)) return false;
      return true;
    });
    const sorted = [...matches];
    if (sortBy === 'title') {
      sorted.sort((a, b) =>
        a.doc.title.localeCompare(b.doc.title, undefined, { sensitivity: 'base' }),
      );
    } else {
      sorted.sort((a, b) => Date.parse(b.doc.updated_at) - Date.parse(a.doc.updated_at));
    }
    return sorted;
  }, [filter, items, search, sortBy]);

  const tabs = [
    { id: 'all' as const, label: 'All', count: counts.all },
    { id: 'owned' as const, label: 'Owned by me', count: counts.owned },
    { id: 'shared' as const, label: 'Shared with me', count: counts.shared },
  ];

  return (
    <ImportDropArea onDropFile={(file) => void handleImportFile(file)}>
      <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
        <AppHeader />

        <Container component="main" maxWidth="lg" sx={{ py: { xs: 4, sm: 5 } }}>
          {/* Header & primary actions */}
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'flex-end' } }}
          >
            <Box>
              <Typography
                variant="h4"
                component="h1"
                sx={{ fontSize: '1.65rem', fontWeight: 700, color: 'text.primary' }}
              >
                Documents
              </Typography>
              <Typography variant="body2" sx={{ mt: 0.5, color: 'text.secondary' }}>
                Signed in as{' '}
                <Box component="span" sx={{ fontWeight: 600, color: 'text.primary' }}>
                  {profile?.full_name ?? 'Member'}
                </Box>
                {' · '}Import supports{' '}
                <Box component="span" sx={{ fontWeight: 600 }}>
                  .txt
                </Box>
                ,{' '}
                <Box component="span" sx={{ fontWeight: 600 }}>
                  .md
                </Box>
                , and{' '}
                <Box component="span" sx={{ fontWeight: 600 }}>
                  .docx
                </Box>{' '}
                (max 2 MB), or drag a file anywhere here.
              </Typography>
            </Box>

            <Stack direction="row" spacing={1.25} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
              <ImportButton
                importing={importing}
                disabled={creating}
                onSelectFile={(file) => void handleImportFile(file)}
              />
              <Button
                type="button"
                variant="contained"
                disabled={creating || importing}
                startIcon={<NoteAddOutlined fontSize="small" aria-hidden="true" />}
                onClick={() => void handleCreate()}
                sx={{ py: 0.9 }}
              >
                {creating ? 'Creating…' : 'New document'}
              </Button>
            </Stack>
          </Stack>

          <Typography
            component="p"
            role="status"
            sx={{
              position: 'absolute',
              width: 1,
              height: 1,
              p: 0,
              m: -1,
              overflow: 'hidden',
              clip: 'rect(0, 0, 0, 0)',
              whiteSpace: 'nowrap',
              border: 0,
            }}
          >
            {statusMessage}
          </Typography>

          {bannerMessage && (
            <Alert
              severity="success"
              role="status"
              onClose={() => setBannerMessage(null)}
              sx={{
                mt: 2.5,
                bgcolor: 'success.light',
                border: '1px solid #BBF7D0',
                color: 'success.main',
              }}
            >
              {bannerMessage}
            </Alert>
          )}

          {error && (
            <Alert
              severity="error"
              onClose={() => setError(null)}
              sx={{
                mt: 2.5,
                bgcolor: 'error.light',
                border: '1px solid #FECACA',
                color: 'error.main',
              }}
            >
              {error}
            </Alert>
          )}

          {/* Compact Recent strip */}
          {filter === 'all' && !search.trim() && !loading && items.length > 0 && (
            <Box component="section" aria-label="Recent documents" sx={{ mt: 3.5 }}>
              <Typography
                variant="overline"
                sx={{
                  display: 'block',
                  mb: 1.25,
                  color: 'text.secondary',
                  fontWeight: 600,
                  letterSpacing: '0.06em',
                  lineHeight: 1.4,
                }}
              >
                Recent
              </Typography>
              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' },
                  gap: 1.5,
                }}
              >
                {recentItems.map((item) => (
                  <Card
                    key={item.doc.id}
                    variant="outlined"
                    sx={{
                      borderRadius: '12px',
                      bgcolor: 'background.paper',
                      borderColor: 'divider',
                      minWidth: 0,
                      transition: 'border-color 120ms ease',
                      '&:hover': {
                        borderColor: '#D0CDC4',
                      },
                    }}
                  >
                    <CardActionArea
                      component={Link}
                      to={`/doc/${item.doc.id}`}
                      sx={{
                        height: '100%',
                        p: 2,
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'stretch',
                        justifyContent: 'space-between',
                        gap: 1.5,
                      }}
                    >
                      <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', minWidth: 0 }}>
                        <Box
                          sx={{
                            width: 34,
                            height: 34,
                            borderRadius: '8px',
                            flexShrink: 0,
                            bgcolor: 'secondary.light',
                            color: 'text.secondary',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <DescriptionOutlined sx={{ fontSize: 18 }} aria-hidden="true" />
                        </Box>
                        <Typography
                          variant="body2"
                          noWrap
                          sx={{
                            fontWeight: 600,
                            color: 'text.primary',
                            minWidth: 0,
                            flex: 1,
                          }}
                        >
                          {item.doc.title}
                        </Typography>
                      </Stack>

                      <Stack
                        direction="row"
                        spacing={1}
                        sx={{ alignItems: 'center', justifyContent: 'space-between' }}
                      >
                        {renderRoleChip(item.role)}
                        <Typography variant="caption" noWrap sx={{ color: 'text.secondary' }}>
                          {formatRelativeTime(item.doc.updated_at)}
                        </Typography>
                      </Stack>
                    </CardActionArea>
                  </Card>
                ))}
              </Box>
            </Box>
          )}

          {/* Filter tabs + sort + search */}
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={1.5}
            sx={{
              mt: 3.5,
              pb: 1.5,
              borderBottom: '1px solid',
              borderColor: 'divider',
              justifyContent: 'space-between',
              alignItems: { xs: 'stretch', md: 'center' },
            }}
          >
            <Tabs
              value={filter}
              onChange={(_, next: FilterTab) => setFilter(next)}
              aria-label="Document filter"
              variant="scrollable"
              scrollButtons="auto"
              allowScrollButtonsMobile
              sx={{
                minHeight: 38,
                '& .MuiTabs-indicator': { display: 'none' },
                '& .MuiTab-root': {
                  minHeight: 36,
                  minWidth: 'auto',
                  px: 1.5,
                  py: 0.75,
                  mr: 0.5,
                  borderRadius: '8px',
                  border: '1px solid transparent',
                  fontSize: '0.875rem',
                  fontWeight: 500,
                  color: 'text.secondary',
                  '&:hover': {
                    bgcolor: 'secondary.light',
                    color: 'text.primary',
                  },
                  '&.Mui-selected': {
                    bgcolor: 'background.paper',
                    color: 'text.primary',
                    fontWeight: 600,
                    borderColor: 'divider',
                  },
                },
              }}
            >
              {tabs.map((tab) => (
                <Tab
                  key={tab.id}
                  value={tab.id}
                  label={
                    <Box
                      component="span"
                      sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}
                    >
                      <Box component="span">{tab.label}</Box>
                      <Box
                        component="span"
                        sx={{
                          px: 0.75,
                          py: 0.125,
                          borderRadius: '999px',
                          bgcolor: 'secondary.light',
                          color: 'text.secondary',
                          fontSize: '0.6875rem',
                          fontWeight: 600,
                          lineHeight: 1.3,
                        }}
                      >
                        {tab.count}
                      </Box>
                    </Box>
                  }
                />
              ))}
            </Tabs>

            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1}
              sx={{ alignItems: { xs: 'stretch', sm: 'center' }, flexShrink: 0 }}
            >
              <FormControl size="small" sx={{ minWidth: { xs: '100%', sm: 156 } }}>
                <InputLabel id="doc-sort-label" className="sr-only">
                  Sort by
                </InputLabel>
                <Select
                  id="doc-sort"
                  labelId="doc-sort-label"
                  name="doc-sort"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOrder)}
                  inputProps={{
                    id: 'doc-sort-input',
                    name: 'doc-sort',
                    'aria-label': 'Sort documents',
                  }}
                >
                  <MenuItem value="updated">Last updated</MenuItem>
                  <MenuItem value="title">Title A–Z</MenuItem>
                </Select>
              </FormControl>

              <TextField
                id="doc-search"
                name="doc-search"
                type="search"
                size="small"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search titles…"
                slotProps={{
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <Search
                          fontSize="small"
                          aria-hidden="true"
                          sx={{ color: 'text.disabled', fontSize: 18 }}
                        />
                      </InputAdornment>
                    ),
                  },
                  htmlInput: {
                    'aria-label': 'Search documents by title',
                  },
                }}
                sx={{ width: { xs: '100%', sm: 240 } }}
              />
            </Stack>
          </Stack>

          {/* Document list */}
          <Box component="section" aria-label="Document list" sx={{ mt: 2 }}>
            {loading ? (
              <Stack spacing={1.25}>
                {[1, 2, 3].map((n) => (
                  <Skeleton
                    key={n}
                    variant="rounded"
                    height={72}
                    sx={{ borderRadius: '12px', bgcolor: 'background.paper', border: '1px solid #E5E3DC' }}
                  />
                ))}
              </Stack>
            ) : filteredItems.length === 0 ? (
              <Paper
                variant="outlined"
                sx={{
                  borderRadius: '12px',
                  borderStyle: 'dashed',
                  borderColor: '#D0CDC4',
                  bgcolor: 'background.paper',
                  px: 3,
                  py: 7,
                  textAlign: 'center',
                }}
              >
                <Box
                  sx={{
                    mx: 'auto',
                    width: 44,
                    height: 44,
                    borderRadius: '50%',
                    bgcolor: 'secondary.light',
                    color: 'text.secondary',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {filter === 'shared' ? (
                    <PeopleOutlined fontSize="small" aria-hidden="true" />
                  ) : (
                    <DescriptionOutlined fontSize="small" aria-hidden="true" />
                  )}
                </Box>
                <Typography
                  variant="subtitle1"
                  component="h2"
                  sx={{ mt: 1.5, fontWeight: 600, color: 'text.primary' }}
                >
                  {search.trim()
                    ? 'No matching documents'
                    : filter === 'shared'
                      ? 'Nothing shared with you yet'
                      : 'No documents yet'}
                </Typography>
                <Typography
                  variant="body2"
                  sx={{ mt: 0.5, maxWidth: 380, mx: 'auto', color: 'text.secondary' }}
                >
                  {search.trim()
                    ? 'Try a different search term or clear your filter.'
                    : filter === 'shared'
                      ? 'When a teammate shares a document with your email, it will appear here with your Viewer or Editor badge.'
                      : 'Create a blank document or import a .txt, .md, or .docx file to get started.'}
                </Typography>
                {!search.trim() && filter !== 'shared' && (
                  <Button
                    type="button"
                    variant="contained"
                    disabled={creating || importing}
                    startIcon={<NoteAddOutlined fontSize="small" aria-hidden="true" />}
                    onClick={() => void handleCreate()}
                    sx={{ mt: 2.5 }}
                  >
                    Create your first document
                  </Button>
                )}
              </Paper>
            ) : (
              <>
                <Paper
                  variant="outlined"
                  sx={{ borderRadius: '12px', overflow: 'hidden', bgcolor: 'background.paper' }}
                >
                  <List disablePadding>
                    {filteredItems.map((item, idx) => {
                      const isOwner = item.role === 'owner';
                      const canRename = item.role === 'owner' || item.role === 'editor';
                      const isRenaming = renamingId === item.doc.id;
                      const sourceLabel = SOURCE_LABELS[item.doc.source_type];

                      return (
                        <Fragment key={item.doc.id}>
                          {idx > 0 && <Divider component="li" />}
                          <ListItem
                            disableGutters
                            sx={{
                              flexDirection: { xs: 'column', sm: 'row' },
                              alignItems: { xs: 'stretch', sm: 'center' },
                              justifyContent: 'space-between',
                              gap: 1.5,
                              px: { xs: 2, sm: 2.5 },
                              py: 1.75,
                              transition: 'background-color 120ms ease',
                              '&:hover': {
                                bgcolor: 'rgba(248, 247, 244, 0.72)',
                              },
                            }}
                          >
                            <Stack
                              direction="row"
                              spacing={1.5}
                              sx={{ minWidth: 0, flex: 1, alignItems: 'flex-start' }}
                            >
                              <Box
                                sx={{
                                  mt: 0.25,
                                  width: 36,
                                  height: 36,
                                  borderRadius: '8px',
                                  flexShrink: 0,
                                  bgcolor: 'secondary.light',
                                  color: 'text.secondary',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                <DescriptionOutlined sx={{ fontSize: 18 }} aria-hidden="true" />
                              </Box>

                              <Box sx={{ minWidth: 0, flex: 1 }}>
                                {isRenaming ? (
                                  <Box
                                    component="form"
                                    onSubmit={(e) => {
                                      e.preventDefault();
                                      void commitRename(item);
                                    }}
                                    sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}
                                  >
                                    <TextField
                                      id={`rename-${item.doc.id}`}
                                      name="rename-title"
                                      type="text"
                                      size="small"
                                      autoFocus
                                      value={renameDraft}
                                      onChange={(e) => setRenameDraft(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Escape') {
                                          setRenamingId(null);
                                        } else if (e.key === 'Enter') {
                                          if (e.nativeEvent.isComposing || e.keyCode === 229) {
                                            e.preventDefault();
                                          }
                                        }
                                      }}
                                      slotProps={{
                                        htmlInput: {
                                          maxLength: 200,
                                          'aria-label': 'New document title',
                                        },
                                      }}
                                      sx={{
                                        flex: 1,
                                        minWidth: 0,
                                        '& .MuiOutlinedInput-input': {
                                          py: 0.75,
                                          fontSize: '0.875rem',
                                          fontWeight: 500,
                                        },
                                      }}
                                    />
                                    <Tooltip title="Save title">
                                      <span>
                                        <IconButton
                                          type="submit"
                                          size="small"
                                          disabled={renameBusy}
                                          aria-label="Save title"
                                          sx={{
                                            bgcolor: 'primary.main',
                                            color: 'primary.contrastText',
                                            borderRadius: '8px',
                                            '&:hover': { bgcolor: 'primary.dark' },
                                            '&.Mui-disabled': {
                                              bgcolor: 'primary.main',
                                              color: 'primary.contrastText',
                                              opacity: 0.5,
                                            },
                                          }}
                                        >
                                          <Check sx={{ fontSize: 16 }} aria-hidden="true" />
                                        </IconButton>
                                      </span>
                                    </Tooltip>
                                    <Tooltip title="Cancel rename">
                                      <span>
                                        <IconButton
                                          type="button"
                                          size="small"
                                          disabled={renameBusy}
                                          onClick={() => setRenamingId(null)}
                                          aria-label="Cancel rename"
                                          sx={{
                                            border: '1px solid',
                                            borderColor: 'divider',
                                            borderRadius: '8px',
                                            color: 'text.secondary',
                                            '&:hover': { bgcolor: 'secondary.light' },
                                          }}
                                        >
                                          <Close sx={{ fontSize: 16 }} aria-hidden="true" />
                                        </IconButton>
                                      </span>
                                    </Tooltip>
                                  </Box>
                                ) : (
                                  <Stack
                                    direction="row"
                                    spacing={1}
                                    sx={{ flexWrap: 'wrap', alignItems: 'center', rowGap: 0.5 }}
                                  >
                                    <Typography
                                      component={Link}
                                      to={`/doc/${item.doc.id}`}
                                      variant="body2"
                                      noWrap
                                      sx={{
                                        fontWeight: 600,
                                        color: 'text.primary',
                                        textDecoration: 'none',
                                        maxWidth: '100%',
                                        '&:hover': { color: 'primary.main' },
                                      }}
                                    >
                                      {item.doc.title}
                                    </Typography>

                                    {sourceLabel && (
                                      <Chip
                                        label={sourceLabel}
                                        size="small"
                                        sx={{
                                          height: 20,
                                          borderRadius: '6px',
                                          bgcolor: 'secondary.light',
                                          color: 'text.secondary',
                                          fontSize: '0.625rem',
                                          letterSpacing: '0.03em',
                                          '& .MuiChip-label': { px: 0.75 },
                                        }}
                                      />
                                    )}

                                    {renderRoleChip(item.role)}
                                  </Stack>
                                )}

                                <Stack
                                  direction="row"
                                  spacing={1.5}
                                  sx={{
                                    mt: 0.625,
                                    flexWrap: 'wrap',
                                    alignItems: 'center',
                                    rowGap: 0.5,
                                    color: 'text.secondary',
                                  }}
                                >
                                  <Stack
                                    direction="row"
                                    spacing={0.75}
                                    sx={{ alignItems: 'center' }}
                                  >
                                    <Avatar
                                      name={item.owner.full_name}
                                      color={item.owner.avatar_color}
                                      size="sm"
                                    />
                                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                                      {isOwner ? 'You' : item.owner.full_name}
                                    </Typography>
                                  </Stack>

                                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                                    Updated {formatRelativeTime(item.doc.updated_at)}
                                  </Typography>

                                  {isOwner && item.shareCount > 0 && (
                                    <Stack
                                      direction="row"
                                      spacing={0.5}
                                      sx={{ alignItems: 'center' }}
                                    >
                                      <PeopleOutlined
                                        sx={{ fontSize: 13, color: 'text.secondary' }}
                                        aria-hidden="true"
                                      />
                                      <Typography
                                        variant="caption"
                                        sx={{ color: 'text.secondary' }}
                                      >
                                        {item.shareCount}{' '}
                                        {item.shareCount === 1 ? 'collaborator' : 'collaborators'}
                                      </Typography>
                                    </Stack>
                                  )}
                                </Stack>
                              </Box>
                            </Stack>

                            <Stack
                              direction="row"
                              spacing={0.5}
                              sx={{ flexShrink: 0, alignItems: 'center', justifyContent: 'flex-end' }}
                            >
                              <Button
                                component={Link}
                                to={`/doc/${item.doc.id}`}
                                variant="outlined"
                                size="small"
                                sx={{ mr: 0.25, py: 0.5, minHeight: 30, fontSize: '0.75rem' }}
                              >
                                Open
                              </Button>

                              {canRename && !isRenaming && (
                                <Tooltip title="Rename">
                                  <IconButton
                                    type="button"
                                    size="small"
                                    aria-label={`Rename ${item.doc.title}`}
                                    onClick={() => {
                                      setRenamingId(item.doc.id);
                                      setRenameDraft(item.doc.title);
                                    }}
                                    sx={{
                                      color: 'text.secondary',
                                      '&:hover': { bgcolor: 'secondary.light', color: 'text.primary' },
                                    }}
                                  >
                                    <EditOutlined sx={{ fontSize: 18 }} aria-hidden="true" />
                                  </IconButton>
                                </Tooltip>
                              )}

                              {isOwner && (
                                <>
                                  <Tooltip title="Share">
                                    <IconButton
                                      type="button"
                                      size="small"
                                      aria-label={`Share ${item.doc.title}`}
                                      onClick={() => setShareTarget(item)}
                                      sx={{
                                        color: 'text.secondary',
                                        '&:hover': {
                                          bgcolor: 'secondary.light',
                                          color: 'text.primary',
                                        },
                                      }}
                                    >
                                      <ShareOutlined sx={{ fontSize: 18 }} aria-hidden="true" />
                                    </IconButton>
                                  </Tooltip>
                                  <Tooltip title="Delete">
                                    <IconButton
                                      type="button"
                                      size="small"
                                      aria-label={`Delete ${item.doc.title}`}
                                      onClick={() => setDeleteTarget(item)}
                                      sx={{
                                        color: 'text.secondary',
                                        '&:hover': { bgcolor: 'error.light', color: 'error.main' },
                                      }}
                                    >
                                      <DeleteOutlined sx={{ fontSize: 18 }} aria-hidden="true" />
                                    </IconButton>
                                  </Tooltip>
                                </>
                              )}
                            </Stack>
                          </ListItem>
                        </Fragment>
                      );
                    })}
                  </List>
                </Paper>

                {items.length >= MAX_DASHBOARD_DOCS && (
                  <Typography
                    variant="caption"
                    sx={{ display: 'block', mt: 1.5, textAlign: 'center', color: 'text.secondary' }}
                  >
                    Showing the {MAX_DASHBOARD_DOCS} most recently updated documents.
                  </Typography>
                )}
              </>
            )}
          </Box>
        </Container>

        {shareTarget && (
          <Suspense fallback={null}>
            <ShareDialog
              open={true}
              documentId={shareTarget.doc.id}
              documentTitle={shareTarget.doc.title}
              owner={shareTarget.owner}
              isOwner={shareTarget.role === 'owner'}
              onClose={() => setShareTarget(null)}
              onSharesChanged={(count) => {
                setItems((prev) => {
                  const next = prev.map((row) =>
                    row.doc.id === shareTarget.doc.id ? { ...row, shareCount: count } : row,
                  );
                  if (userId) dashboardListCache.set(userId, next);
                  return next;
                });
              }}
            />
          </Suspense>
        )}

        <ConfirmDialog
          open={deleteTarget !== null}
          title="Delete document?"
          description={
            deleteTarget
              ? `"${deleteTarget.doc.title}" and all sharing permissions for it will be permanently deleted.`
              : ''
          }
          confirmLabel="Delete"
          destructive
          busy={deleteBusy}
          onConfirm={() => void handleConfirmDelete()}
          onCancel={() => {
            if (!deleteBusy) setDeleteTarget(null);
          }}
        />
      </Box>
    </ImportDropArea>
  );
}
