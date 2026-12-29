import MuiAvatar from '@mui/material/Avatar';
import { getInitials } from '../lib/format';

interface AvatarProps {
  name: string;
  color?: string;
  size?: 'sm' | 'md';
}

export function Avatar({ name, color = '#1D4ED8', size = 'sm' }: AvatarProps) {
  const dimension = size === 'sm' ? 24 : 32;
  const fontSize = size === 'sm' ? 10 : 12;

  return (
    <MuiAvatar
      aria-hidden="true"
      sx={{
        width: dimension,
        height: dimension,
        fontSize,
        fontWeight: 600,
        bgcolor: color,
        color: '#FFFFFF',
        flexShrink: 0,
        userSelect: 'none',
      }}
    >
      {getInitials(name)}
    </MuiAvatar>
  );
}
