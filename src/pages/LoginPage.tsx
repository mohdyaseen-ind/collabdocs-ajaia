import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Container from '@mui/material/Container';
import Divider from '@mui/material/Divider';
import Grid from '@mui/material/Grid';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ArrowForwardOutlined from '@mui/icons-material/ArrowForwardOutlined';
import DescriptionOutlined from '@mui/icons-material/DescriptionOutlined';
import GroupOutlined from '@mui/icons-material/GroupOutlined';
import LockOutlined from '@mui/icons-material/LockOutlined';
import ShieldOutlined from '@mui/icons-material/ShieldOutlined';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import { useAuth } from '../contexts/AuthContext';
import { isValidEmail } from '../lib/format';
import { DEMO_ACCOUNTS } from '../types/database';
import { Avatar } from '../components/Avatar';

const HIGHLIGHTS = [
  {
    icon: ShieldOutlined,
    text: 'Postgres Row Level Security with Owner, Editor, and Viewer boundaries',
  },
  {
    icon: UploadFileOutlined,
    text: 'Client-side .txt, .md, and .docx import (sanitized before saving as JSON)',
  },
  {
    icon: LockOutlined,
    text: 'Single-flight autosave and optimistic locking to catch conflicting edits',
  },
] as const;

export function LoginPage() {
  const { user, loading, signInWithEmail, signUpWithEmail } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo =
    (location.state as { from?: string } | null)?.from &&
    typeof (location.state as { from?: string }).from === 'string'
      ? (location.state as { from: string }).from
      : '/';

  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [demoLoadingEmail, setDemoLoadingEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  if (!loading && user) {
    return <Navigate to={redirectTo} replace />;
  }

  const handleModeChange = (nextMode: 'signin' | 'signup') => {
    setMode(nextMode);
    setError(null);
    setInfo(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (!isValidEmail(normalizedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (mode === 'signup' && !fullName.trim()) {
      setError('Please enter your name.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'signin') {
        const result = await signInWithEmail(normalizedEmail, password);
        if (result.error) {
          setError(result.error);
          return;
        }
        navigate(redirectTo, { replace: true });
      } else {
        const result = await signUpWithEmail(fullName.trim(), normalizedEmail, password);
        if (result.error) {
          setError(result.error);
          return;
        }
        if (result.needsEmailConfirmation) {
          setInfo('Account created! Check your email to confirm your address before signing in.');
          setMode('signin');
          return;
        }
        navigate(redirectTo, { replace: true });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoSignIn = async (demoEmail: string, demoPassword: string) => {
    setError(null);
    setInfo(null);
    setDemoLoadingEmail(demoEmail);
    try {
      const result = await signInWithEmail(demoEmail, demoPassword);
      if (result.error) {
        setError(result.error);
        return;
      }
      navigate(redirectTo, { replace: true });
    } finally {
      setDemoLoadingEmail(null);
    }
  };

  const busy = submitting || demoLoadingEmail !== null;

  return (
    <Box
      component="main"
      sx={{
        minHeight: '100vh',
        bgcolor: 'background.default',
        display: 'flex',
        alignItems: { xs: 'flex-start', md: 'center' },
        py: { xs: 5, sm: 8 },
      }}
    >
      <Container maxWidth="lg">
        <Grid container spacing={{ xs: 5, md: 8 }} sx={{ alignItems: 'center' }}>
          {/* Product intro column */}
          <Grid size={{ xs: 12, md: 6 }}>
            <Stack spacing={3}>
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                <Box
                  sx={{
                    width: 40,
                    height: 40,
                    borderRadius: '10px',
                    bgcolor: 'primary.main',
                    color: 'primary.contrastText',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <DescriptionOutlined fontSize="small" aria-hidden="true" />
                </Box>
                <Typography
                  variant="h6"
                  component="span"
                  sx={{ fontWeight: 700, letterSpacing: '-0.02em', color: 'text.primary' }}
                >
                  CollabDocs
                </Typography>
              </Stack>

              <Typography
                variant="h3"
                component="h1"
                sx={{
                  maxWidth: 560,
                  fontSize: { xs: '1.9rem', sm: '2.2rem' },
                  lineHeight: 1.18,
                  fontWeight: 700,
                  letterSpacing: '-0.025em',
                  color: 'text.primary',
                }}
              >
                A calm, focused workspace for shared team documents.
              </Typography>

              <Typography
                variant="body1"
                sx={{ maxWidth: 440, lineHeight: 1.65, color: 'text.secondary' }}
              >
                Create rich-text docs, import Word, Markdown, or plain text files, and share with
                database-enforced Viewer and Editor permissions—without spreadsheet bloat or silent
                overwrites.
              </Typography>

              <Stack component="ul" spacing={1.5} sx={{ listStyle: 'none', m: 0, p: 0 }}>
                {HIGHLIGHTS.map(({ icon: Icon, text }) => (
                  <Stack
                    key={text}
                    component="li"
                    direction="row"
                    spacing={1.25}
                    sx={{ alignItems: 'flex-start' }}
                  >
                    <Icon
                      aria-hidden="true"
                      sx={{ fontSize: 18, color: 'primary.main', mt: '2px', flexShrink: 0 }}
                    />
                    <Typography variant="body2" sx={{ color: 'text.secondary', lineHeight: 1.5 }}>
                      {text}
                    </Typography>
                  </Stack>
                ))}
              </Stack>
            </Stack>
          </Grid>

          {/* Auth & demo sign-in card */}
          <Grid size={{ xs: 12, md: 6 }}>
            <Paper
              variant="outlined"
              sx={{
                maxWidth: 460,
                mx: { xs: 'auto', md: 0 },
                ml: { md: 'auto' },
                p: { xs: 3, sm: 4 },
                borderRadius: '12px',
                bgcolor: 'background.paper',
              }}
            >
              <Box
                sx={{
                  p: 0.5,
                  borderRadius: '10px',
                  bgcolor: 'secondary.light',
                }}
              >
                <Tabs
                  value={mode}
                  onChange={(_, next: 'signin' | 'signup') => handleModeChange(next)}
                  variant="fullWidth"
                  aria-label="Authentication mode"
                  sx={{
                    minHeight: 36,
                    '& .MuiTabs-indicator': { display: 'none' },
                    '& .MuiTab-root': {
                      minHeight: 34,
                      py: 0.75,
                      borderRadius: '6px',
                      border: '1px solid transparent',
                      fontSize: '0.875rem',
                      fontWeight: 500,
                      color: 'text.secondary',
                      transition: 'background-color 140ms ease, color 140ms ease, border-color 140ms ease',
                      '&.Mui-selected': {
                        bgcolor: 'background.paper',
                        borderColor: 'divider',
                        color: 'text.primary',
                        fontWeight: 600,
                      },
                    },
                  }}
                >
                  <Tab
                    id="tab-signin"
                    value="signin"
                    label="Sign in"
                    aria-controls="auth-tabpanel"
                  />
                  <Tab
                    id="tab-signup"
                    value="signup"
                    label="Create account"
                    aria-controls="auth-tabpanel"
                  />
                </Tabs>
              </Box>

              <Box
                component="form"
                id="auth-tabpanel"
                role="tabpanel"
                aria-labelledby={mode === 'signin' ? 'tab-signin' : 'tab-signup'}
                onSubmit={(e) => void handleSubmit(e)}
                sx={{ mt: 3 }}
              >
                <Stack spacing={2}>
                  {mode === 'signup' && (
                    <TextField
                      id="auth-name"
                      name="auth-name"
                      label="Full name"
                      type="text"
                      size="small"
                      fullWidth
                      autoComplete="name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Dana Rivera"
                    />
                  )}

                  <TextField
                    id="auth-email"
                    name="auth-email"
                    label="Email"
                    type="email"
                    size="small"
                    fullWidth
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                  />

                  <TextField
                    id="auth-password"
                    name="auth-password"
                    label="Password"
                    type="password"
                    size="small"
                    fullWidth
                    autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                  />

                  {mode === 'signup' && (
                    <Typography
                      variant="caption"
                      sx={{ color: 'text.secondary', lineHeight: 1.45 }}
                    >
                      Reviewing quickly? Skip signup and use the one-click demo accounts
                      below—Supabase&apos;s free-tier mailer caps confirmation emails to a couple
                      per hour.
                    </Typography>
                  )}

                  {error && (
                    <Alert
                      severity="error"
                      sx={{
                        border: '1px solid #FECACA',
                        bgcolor: 'error.light',
                        color: 'error.main',
                        fontSize: '0.8125rem',
                        py: 0.25,
                      }}
                    >
                      {error}
                    </Alert>
                  )}

                  {info && (
                    <Alert
                      severity="info"
                      role="status"
                      sx={{
                        border: '1px solid #BFDBFE',
                        bgcolor: 'primary.light',
                        color: 'primary.dark',
                        fontSize: '0.8125rem',
                        py: 0.25,
                      }}
                    >
                      {info}
                    </Alert>
                  )}

                  <Button
                    type="submit"
                    variant="contained"
                    size="large"
                    fullWidth
                    disabled={busy}
                    endIcon={
                      submitting ? (
                        <CircularProgress size={16} color="inherit" aria-hidden="true" />
                      ) : (
                        <ArrowForwardOutlined fontSize="small" aria-hidden="true" />
                      )
                    }
                    sx={{ py: 1.15, fontSize: '0.875rem' }}
                  >
                    {submitting
                      ? 'Please wait…'
                      : mode === 'signin'
                        ? 'Sign in'
                        : 'Create account'}
                  </Button>
                </Stack>
              </Box>

              {/* One-click real Supabase Auth demo accounts */}
              <Divider sx={{ my: 3 }} />

              <Stack spacing={1.25}>
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{ alignItems: 'center', justifyContent: 'space-between' }}
                >
                  <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                    <GroupOutlined
                      aria-hidden="true"
                      sx={{ fontSize: 16, color: 'primary.main' }}
                    />
                    <Typography
                      variant="caption"
                      sx={{ fontWeight: 700, color: 'text.primary', fontSize: '0.75rem' }}
                    >
                      One-click demo accounts
                    </Typography>
                  </Stack>
                  <Chip
                    label="Public demo only"
                    size="small"
                    sx={{
                      height: 20,
                      fontSize: '0.625rem',
                      bgcolor: 'secondary.light',
                      color: 'text.secondary',
                    }}
                  />
                </Stack>

                <Typography variant="caption" sx={{ color: 'text.secondary', lineHeight: 1.5 }}>
                  Signs into real Supabase Auth users with pre-seeded shared docs. Password:{' '}
                  <Box
                    component="code"
                    sx={{
                      px: 0.75,
                      py: 0.25,
                      borderRadius: '4px',
                      bgcolor: 'secondary.light',
                      color: 'text.primary',
                      fontSize: '0.6875rem',
                      fontFamily:
                        "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace",
                    }}
                  >
                    DemoPass123!
                  </Box>
                </Typography>

                <List disablePadding sx={{ display: 'flex', flexDirection: 'column', gap: 1, pt: 0.5 }}>
                  {DEMO_ACCOUNTS.map((acct) => {
                    const isLoadingThis = demoLoadingEmail === acct.email;
                    return (
                      <ListItem key={acct.email} disablePadding>
                        <ListItemButton
                          component="button"
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDemoSignIn(acct.email, acct.password)}
                          sx={{
                            width: '100%',
                            gap: 1.5,
                            px: 1.5,
                            py: 1.25,
                            textAlign: 'left',
                            borderRadius: '12px',
                            border: '1px solid',
                            borderColor: 'divider',
                            bgcolor: 'background.default',
                            transition: 'background-color 140ms ease, border-color 140ms ease',
                            '&:hover': {
                              borderColor: '#D0CDC4',
                              bgcolor: 'secondary.light',
                            },
                            '&.Mui-disabled': {
                              opacity: 0.55,
                            },
                          }}
                        >
                          <Avatar name={acct.name} color={acct.avatarColor} size="md" />
                          <Box sx={{ minWidth: 0, flex: 1 }}>
                            <Stack
                              direction="row"
                              spacing={1}
                              sx={{ alignItems: 'center', justifyContent: 'space-between' }}
                            >
                              <Typography
                                variant="body2"
                                noWrap
                                sx={{ fontWeight: 600, color: 'text.primary' }}
                              >
                                {acct.name}
                              </Typography>
                              <Stack
                                direction="row"
                                spacing={0.5}
                                sx={{ alignItems: 'center', flexShrink: 0 }}
                              >
                                {isLoadingThis && (
                                  <CircularProgress size={12} aria-hidden="true" />
                                )}
                                <Typography
                                  variant="caption"
                                  sx={{ fontWeight: 600, color: 'primary.main', fontSize: '0.6875rem' }}
                                >
                                  {isLoadingThis ? 'Signing in…' : 'Sign in →'}
                                </Typography>
                              </Stack>
                            </Stack>
                            <Typography
                              variant="caption"
                              noWrap
                              sx={{ display: 'block', color: 'text.secondary' }}
                            >
                              {acct.summary}
                            </Typography>
                          </Box>
                        </ListItemButton>
                      </ListItem>
                    );
                  })}
                </List>
              </Stack>
            </Paper>
          </Grid>
        </Grid>
      </Container>
    </Box>
  );
}
