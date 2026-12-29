import { Suspense, lazy, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { isSecretKeyMisconfigured } from './lib/supabase';

const LoginPage = lazy(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const DocumentPage = lazy(() =>
  import('./pages/DocumentPage').then((m) => ({ default: m.DocumentPage })),
);

function RouteLoadingFallback() {
  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 1.5,
        bgcolor: 'background.default',
        color: 'text.secondary',
      }}
    >
      <CircularProgress size={20} thickness={4} />
      <Typography variant="body2" color="text.secondary">
        Loading workspace…
      </Typography>
    </Box>
  );
}

function ConfigRequiredScreen() {
  return (
    <Box
      component="main"
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        bgcolor: 'background.default',
        px: 2,
      }}
    >
      <Paper variant="outlined" sx={{ maxWidth: 440, p: 3.5, borderRadius: '12px' }}>
        <Stack spacing={2}>
          <Box
            sx={{
              width: 44,
              height: 44,
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              bgcolor: 'warning.light',
              color: 'warning.main',
            }}
          >
            <WarningAmberOutlinedIcon fontSize="small" aria-hidden="true" />
          </Box>
          <Typography variant="h6" component="h1">
            {isSecretKeyMisconfigured
              ? 'Refusing to load with a secret key'
              : 'Supabase configuration required'}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.65 }}>
            {isSecretKeyMisconfigured ? (
              <>
                <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> appears to contain a secret key (
                <code>sb_secret_...</code>). Replace it with your browser-safe publishable key (
                <code>sb_publishable_...</code>).
              </>
            ) : (
              <>
                Copy <code>.env.example</code> to <code>.env.local</code> and set{' '}
                <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code>, then
                restart the dev server.
              </>
            )}
          </Typography>
        </Stack>
      </Paper>
    </Box>
  );
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading, configured } = useAuth();
  const location = useLocation();

  if (!configured) {
    return <ConfigRequiredScreen />;
  }

  if (loading) {
    return <RouteLoadingFallback />;
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  return <>{children}</>;
}

function AppRoutes() {
  const { configured } = useAuth();
  if (!configured) return <ConfigRequiredScreen />;

  return (
    <Suspense fallback={<RouteLoadingFallback />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/"
          element={
            <RequireAuth>
              <DashboardPage />
            </RequireAuth>
          }
        />
        <Route
          path="/doc/:id"
          element={
            <RequireAuth>
              <DocumentPage />
            </RequireAuth>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
