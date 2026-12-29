import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { CssBaseline, ThemeProvider } from '@mui/material';
import { App } from './App';
import { theme } from './theme';
import './index.css';

// Recover once if an open tab requests an outdated lazy chunk after a redeploy/rebuild.
const PRELOAD_RELOAD_KEY = 'collabdocs_preload_reload';
window.addEventListener('vite:preloadError', (event) => {
  try {
    if (sessionStorage.getItem(PRELOAD_RELOAD_KEY) === '1') return;
    sessionStorage.setItem(PRELOAD_RELOAD_KEY, '1');
    event.preventDefault();
    window.location.reload();
  } catch {
    // sessionStorage unavailable (e.g. restricted browsing mode); let the caller surface the error.
  }
});
window.setTimeout(() => {
  try {
    sessionStorage.removeItem(PRELOAD_RELOAD_KEY);
  } catch {
    // Ignore storage access errors.
  }
}, 5000);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <App />
    </ThemeProvider>
  </StrictMode>,
);
