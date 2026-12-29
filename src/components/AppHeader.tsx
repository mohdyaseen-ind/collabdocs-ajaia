import { useId, useState, type MouseEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Alert from '@mui/material/Alert';
import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import CheckOutlinedIcon from '@mui/icons-material/CheckOutlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import GroupOutlinedIcon from '@mui/icons-material/GroupOutlined';
import KeyboardArrowDownOutlinedIcon from '@mui/icons-material/KeyboardArrowDownOutlined';
import LogoutOutlinedIcon from '@mui/icons-material/LogoutOutlined';
import { useAuth } from '../contexts/AuthContext';
import { DEMO_ACCOUNTS } from '../types/database';
import { Avatar } from './Avatar';

interface AppHeaderProps {
  onBeforeLeave?: () => boolean;
  rightSlot?: React.ReactNode;
}

export function AppHeader({ onBeforeLeave, rightSlot }: AppHeaderProps) {
  const { profile, signOut, signInWithEmail } = useAuth();
  const navigate = useNavigate();
  const menuId = useId();
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const [switchingEmail, setSwitchingEmail] = useState<string | null>(null);
  const [switchError, setSwitchError] = useState<string | null>(null);

  const menuOpen = Boolean(anchorEl);

  const handleOpenMenu = (event: MouseEvent<HTMLButtonElement>) => {
    setSwitchError(null);
    setAnchorEl(event.currentTarget);
  };

  const handleCloseMenu = () => {
    setAnchorEl(null);
  };

  const handleSignOut = async () => {
    if (onBeforeLeave && !onBeforeLeave()) return;
    setAnchorEl(null);
    await signOut();
    navigate('/login');
  };

  // Sign directly into the target demo account without calling signOut() first,
  // avoiding silent logout on error and transient /login redirect races on private docs.
  const handleSwitchDemo = async (email: string, password: string) => {
    if (email === profile?.email) {
      setAnchorEl(null);
      return;
    }
    if (onBeforeLeave && !onBeforeLeave()) return;

    setSwitchingEmail(email);
    setSwitchError(null);
    const { error } = await signInWithEmail(email, password);
    setSwitchingEmail(null);
    if (error) {
      setSwitchError(error);
      return;
    }
    setAnchorEl(null);
    navigate('/');
  };

  return (
    <AppBar position="sticky" className="no-print">
      <Toolbar
        disableGutters
        sx={{
          mx: 'auto',
          width: '100%',
          maxWidth: 1152,
          minHeight: { xs: 56, sm: 56 },
          height: 56,
          px: { xs: 2, sm: 3 },
          justifyContent: 'space-between',
          gap: 2,
        }}
      >
        <Box sx={{ display: 'flex', minWidth: 0, alignItems: 'center', gap: 1.5 }}>
          <Box
            component={Link}
            to="/"
            onClick={(e: MouseEvent<HTMLAnchorElement>) => {
              if (onBeforeLeave && !onBeforeLeave()) e.preventDefault();
            }}
            sx={{
              display: 'inline-flex',
              flexShrink: 0,
              alignItems: 'center',
              gap: 1,
              borderRadius: '8px',
              fontSize: 14,
              fontWeight: 600,
              letterSpacing: '-0.015em',
              color: 'text.primary',
              textDecoration: 'none',
              '&:hover': { opacity: 0.8 },
            }}
          >
            <Box
              component="span"
              sx={{
                display: 'inline-flex',
                width: 28,
                height: 28,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: '8px',
                bgcolor: 'primary.main',
                color: 'primary.contrastText',
              }}
            >
              <DescriptionOutlinedIcon sx={{ fontSize: 18 }} aria-hidden="true" />
            </Box>
            <span>CollabDocs</span>
          </Box>
          {rightSlot && (
            <Divider
              orientation="vertical"
              flexItem
              aria-hidden="true"
              sx={{ height: 16, alignSelf: 'center' }}
            />
          )}
          {rightSlot}
        </Box>

        {profile && (
          <Box sx={{ flexShrink: 0 }}>
            <Button
              type="button"
              onClick={handleOpenMenu}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              aria-controls={menuOpen ? menuId : undefined}
              variant="outlined"
              color="inherit"
              sx={{
                minWidth: 0,
                borderRadius: '999px',
                borderColor: 'divider',
                bgcolor: 'background.paper',
                py: 0.5,
                pl: 0.5,
                pr: 1.25,
                gap: 1,
                color: 'text.primary',
                '&:hover': {
                  bgcolor: 'secondary.light',
                  borderColor: '#D0CDC4',
                },
              }}
            >
              <Avatar name={profile.full_name} color={profile.avatar_color} size="sm" />
              <Typography
                component="span"
                variant="body2"
                noWrap
                sx={{
                  display: { xs: 'none', sm: 'inline' },
                  maxWidth: '10rem',
                  fontWeight: 500,
                }}
              >
                {profile.full_name}
              </Typography>
              <KeyboardArrowDownOutlinedIcon
                sx={{ fontSize: 16, color: 'text.secondary' }}
                aria-hidden="true"
              />
            </Button>

            <Menu
              id={menuId}
              anchorEl={anchorEl}
              open={menuOpen}
              onClose={handleCloseMenu}
              anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
              transformOrigin={{ vertical: 'top', horizontal: 'right' }}
              slotProps={{
                paper: {
                  sx: {
                    mt: 1,
                    width: 280,
                    borderRadius: '12px',
                    border: '1px solid',
                    borderColor: 'divider',
                    boxShadow: '0 4px 16px -4px rgba(24, 24, 27, 0.1)',
                  },
                },
                list: {
                  'aria-label': 'Account menu',
                  sx: { py: 0 },
                },
              }}
            >
              <Box sx={{ px: 2, py: 1.25 }}>
                <Typography variant="body2" noWrap sx={{ fontWeight: 600, color: 'text.primary' }}>
                  {profile.full_name}
                </Typography>
                <Typography variant="caption" noWrap sx={{ display: 'block', color: 'text.secondary' }}>
                  {profile.email}
                </Typography>
              </Box>

              <Divider />

              <Box sx={{ py: 1 }}>
                <Box
                  sx={{
                    mb: 0.5,
                    px: 2,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 1,
                  }}
                >
                  <Typography
                    variant="caption"
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 0.75,
                      fontSize: 11,
                      fontWeight: 600,
                      letterSpacing: '0.04em',
                      textTransform: 'uppercase',
                      color: 'text.secondary',
                    }}
                  >
                    <GroupOutlinedIcon sx={{ fontSize: 16 }} aria-hidden="true" />
                    Switch demo account
                  </Typography>
                  <Typography variant="caption" sx={{ fontSize: 10, color: 'text.secondary' }}>
                    Public demo
                  </Typography>
                </Box>

                {switchError && (
                  <Alert
                    severity="error"
                    sx={{
                      mx: 1.5,
                      mb: 1,
                      py: 0.25,
                      px: 1,
                      fontSize: 11,
                      '& .MuiAlert-icon': { fontSize: 16, mr: 0.75, py: 0.5 },
                      '& .MuiAlert-message': { py: 0.5 },
                    }}
                  >
                    {switchError}
                  </Alert>
                )}

                {DEMO_ACCOUNTS.map((acct) => {
                  const active = acct.email === profile.email;
                  return (
                    <MenuItem
                      key={acct.email}
                      disabled={switchingEmail !== null}
                      selected={active}
                      onClick={() => void handleSwitchDemo(acct.email, acct.password)}
                      sx={{
                        mx: 0.75,
                        px: 1,
                        py: 0.75,
                        borderRadius: '8px',
                        gap: 1,
                      }}
                    >
                      <ListItemIcon sx={{ minWidth: 'auto' }}>
                        <Avatar name={acct.name} color={acct.avatarColor} size="sm" />
                      </ListItemIcon>
                      <ListItemText
                        primary={acct.name}
                        secondary={switchingEmail === acct.email ? 'Signing in…' : acct.email}
                        sx={{ my: 0, minWidth: 0 }}
                        slotProps={{
                          primary: {
                            variant: 'caption',
                            noWrap: true,
                            sx: {
                              display: 'block',
                              fontSize: 12,
                              fontWeight: 500,
                              color: 'text.primary',
                            },
                          },
                          secondary: {
                            variant: 'caption',
                            noWrap: true,
                            sx: {
                              display: 'block',
                              fontSize: 11,
                              color: 'text.secondary',
                            },
                          },
                        }}
                      />
                      {active && (
                        <CheckOutlinedIcon
                          sx={{ fontSize: 16, color: 'primary.main', flexShrink: 0 }}
                          aria-hidden="true"
                        />
                      )}
                    </MenuItem>
                  );
                })}
              </Box>

              <Divider />

              <Box sx={{ p: 0.75 }}>
                <MenuItem
                  onClick={() => void handleSignOut()}
                  sx={{
                    px: 1.25,
                    py: 0.75,
                    borderRadius: '8px',
                    color: 'error.main',
                    '&:hover': { bgcolor: 'error.light' },
                  }}
                >
                  <ListItemIcon sx={{ minWidth: 28, color: 'error.main' }}>
                    <LogoutOutlinedIcon fontSize="small" aria-hidden="true" />
                  </ListItemIcon>
                  <ListItemText
                    primary="Sign out"
                    sx={{ my: 0 }}
                    slotProps={{
                      primary: {
                        variant: 'body2',
                        sx: { fontWeight: 500, color: 'error.main' },
                      },
                    }}
                  />
                </MenuItem>
              </Box>
            </Menu>
          </Box>
        )}
      </Toolbar>
    </AppBar>
  );
}
