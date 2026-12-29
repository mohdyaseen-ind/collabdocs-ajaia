import { createTheme } from '@mui/material/styles';

/**
 * Warm editorial Material UI theme inspired by Google Docs & Material 3.
 * Uses crisp hairline borders, subtle paper elevation, and high-contrast ink.
 */
export const theme = createTheme({
  cssVariables: true,
  palette: {
    mode: 'light',
    primary: {
      main: '#1D4ED8',
      dark: '#1E40AF',
      light: '#EFF6FF',
      contrastText: '#FFFFFF',
    },
    secondary: {
      main: '#57534E',
      dark: '#18181B',
      light: '#F2F0EB',
      contrastText: '#FFFFFF',
    },
    success: {
      main: '#15803D',
      light: '#F0FDF4',
    },
    warning: {
      main: '#B45309',
      light: '#FFFBEB',
    },
    error: {
      main: '#B91C1C',
      light: '#FEF2F2',
    },
    background: {
      default: '#F8F7F4',
      paper: '#FFFFFF',
    },
    text: {
      primary: '#18181B',
      secondary: '#57534E',
      disabled: '#A8A29E',
    },
    divider: '#E5E3DC',
  },
  shape: {
    borderRadius: 10,
  },
  typography: {
    fontFamily:
      "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
    h1: { fontWeight: 700, letterSpacing: '-0.025em' },
    h2: { fontWeight: 700, letterSpacing: '-0.02em' },
    h3: { fontWeight: 600, letterSpacing: '-0.015em' },
    h4: { fontWeight: 600, letterSpacing: '-0.01em' },
    h5: { fontWeight: 600 },
    h6: { fontWeight: 600 },
    button: {
      textTransform: 'none',
      fontWeight: 600,
    },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        html: {
          backgroundColor: '#F8F7F4',
        },
        body: {
          backgroundColor: '#F8F7F4',
          color: '#18181B',
          WebkitFontSmoothing: 'antialiased',
          textRendering: 'optimizeLegibility',
        },
        ':focus-visible': {
          outline: '2px solid #1D4ED8',
          outlineOffset: '2px',
        },
      },
    },
    MuiButton: {
      defaultProps: {
        disableElevation: true,
      },
      styleOverrides: {
        root: {
          borderRadius: 8,
          paddingInline: 14,
        },
        outlined: {
          borderColor: '#D0CDC4',
          color: '#18181B',
          backgroundColor: '#FFFFFF',
          '&:hover': {
            backgroundColor: '#F2F0EB',
            borderColor: '#A8A29E',
          },
        },
      },
    },
    MuiPaper: {
      defaultProps: {
        elevation: 0,
      },
      styleOverrides: {
        outlined: {
          borderColor: '#E5E3DC',
        },
      },
    },
    MuiAppBar: {
      defaultProps: {
        elevation: 0,
        color: 'inherit',
      },
      styleOverrides: {
        root: {
          backgroundColor: '#FFFFFF',
          borderBottom: '1px solid #E5E3DC',
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          fontWeight: 600,
          borderRadius: 999,
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          borderRadius: 14,
          border: '1px solid #E5E3DC',
          boxShadow: '0 24px 64px -12px rgba(24, 24, 27, 0.22)',
        },
      },
    },
    MuiDrawer: {
      styleOverrides: {
        paper: {
          borderColor: '#E5E3DC',
          boxShadow: '0 24px 64px -12px rgba(24, 24, 27, 0.2)',
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          backgroundColor: '#FFFFFF',
          borderRadius: 8,
          '& .MuiOutlinedInput-notchedOutline': {
            borderColor: '#D0CDC4',
          },
          '&:hover .MuiOutlinedInput-notchedOutline': {
            borderColor: '#A8A29E',
          },
        },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          fontWeight: 600,
          minHeight: 40,
        },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: {
          borderRadius: 10,
        },
      },
    },
  },
});
