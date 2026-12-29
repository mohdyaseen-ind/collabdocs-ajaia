import AvatarGroup from '@mui/material/AvatarGroup';
import Badge from '@mui/material/Badge';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import type { PresenceParticipant } from '../hooks/useDocumentPresence';
import { Avatar } from './Avatar';

interface PresenceAvatarsProps {
  participants: PresenceParticipant[];
}

const MAX_VISIBLE_AVATARS = 4;

interface PresenceBadgeAvatarProps {
  person: PresenceParticipant;
  className?: string;
  variant?: 'circular' | 'rounded' | 'square';
}

// Absorbs AvatarGroup's injected `variant` prop so Badge receives only valid Badge props.
function PresenceBadgeAvatar({ person, className, variant }: PresenceBadgeAvatarProps) {
  void variant;
  return (
    <Tooltip title={`${person.fullName} (${person.role}) is viewing`} arrow>
      <Box component="span" className={className} sx={{ display: 'inline-flex' }}>
        <Badge
          overlap="circular"
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          variant="dot"
          sx={{
            '& .MuiBadge-badge': {
              bgcolor: 'success.main',
              width: 8,
              height: 8,
              minWidth: 8,
              borderRadius: '50%',
              border: '1.5px solid',
              borderColor: 'background.paper',
            },
          }}
        >
          <Avatar name={person.fullName} color={person.avatarColor} size="sm" />
        </Badge>
      </Box>
    </Tooltip>
  );
}

export function PresenceAvatars({ participants }: PresenceAvatarsProps) {
  if (participants.length === 0) return null;

  // AvatarGroup with max=4 renders 3 avatars + surplus when length > 4.
  const overflow =
    participants.length > MAX_VISIBLE_AVATARS
      ? participants.slice(Math.max(0, MAX_VISIBLE_AVATARS - 1))
      : [];
  const summaryLabel = `Also here: ${participants.map((p) => p.fullName).join(', ')}`;
  const overflowTitle = overflow
    .map((p) => `${p.fullName} (${p.role}) is viewing`)
    .join(', ');

  return (
    <Paper
      variant="outlined"
      role="group"
      aria-label={summaryLabel}
      sx={{
        display: 'inline-flex',
        flexShrink: 0,
        alignItems: 'center',
        gap: { xs: 0, sm: 0.75 },
        borderRadius: '999px',
        borderColor: 'divider',
        bgcolor: 'background.paper',
        py: 0.25,
        pl: 0.5,
        pr: { xs: 0.5, sm: 1.25 },
      }}
    >
      <AvatarGroup
        max={MAX_VISIBLE_AVATARS}
        spacing={6}
        renderSurplus={(surplus) => (
          <Tooltip title={overflowTitle} arrow>
            <Box
              component="span"
              aria-hidden="true"
              sx={{
                display: 'inline-flex',
                width: '100%',
                height: '100%',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              +{surplus}
            </Box>
          </Tooltip>
        )}
        slotProps={{
          surplus: {
            'aria-hidden': true,
            sx: {
              width: 24,
              height: 24,
              fontSize: 10,
              fontWeight: 600,
              bgcolor: 'secondary.light',
              color: 'text.secondary',
              border: '2px solid',
              borderColor: 'background.paper',
              boxSizing: 'content-box',
              marginLeft: '-6px',
            },
          },
        }}
        sx={{
          '& > .MuiAvatarGroup-avatar': {
            marginLeft: '-6px',
            '&:last-child': {
              marginLeft: 0,
            },
          },
          '& .MuiBadge-root .MuiAvatar-root': {
            border: '2px solid',
            borderColor: 'background.paper',
            boxSizing: 'content-box',
            marginLeft: 0,
          },
        }}
      >
        {participants.map((person) => (
          <PresenceBadgeAvatar key={person.userId} person={person} />
        ))}
      </AvatarGroup>
      <Typography
        component="span"
        aria-hidden="true"
        variant="caption"
        sx={{
          display: { xs: 'none', sm: 'inline' },
          fontSize: 11,
          fontWeight: 500,
          color: 'text.secondary',
          lineHeight: 1.2,
          whiteSpace: 'nowrap',
        }}
      >
        {participants.length} viewing
      </Typography>
    </Paper>
  );
}
