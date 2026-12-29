const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

export function formatRelativeTime(isoDate: string): string {
  const target = new Date(isoDate).getTime();
  if (Number.isNaN(target)) return 'Unknown';

  const diffSeconds = Math.round((target - Date.now()) / 1000);
  const absSeconds = Math.abs(diffSeconds);

  if (absSeconds < 45) return 'Just now';
  if (absSeconds < 3600) return rtf.format(Math.round(diffSeconds / 60), 'minute');
  if (absSeconds < 86400) return rtf.format(Math.round(diffSeconds / 3600), 'hour');
  if (absSeconds < 604800) return rtf.format(Math.round(diffSeconds / 86400), 'day');

  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: new Date(target).getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  }).format(target);
}

export function sanitizeDocTitle(
  raw: string,
  options: { stripExtension?: boolean; fallback?: string; maxLength?: number } = {},
): string {
  const { stripExtension = false, fallback = 'Untitled Document', maxLength = 120 } = options;
  // Strip non-whitespace ASCII control chars (including \u0000, which PostgREST/Postgres
  // rejects with 22P05) while letting \t, \n, \r, \v, \f collapse cleanly to spaces below.
  let cleaned = raw.replace(/[\u0000-\u0008\u000E-\u001F\u007F]/g, '');

  if (stripExtension) {
    cleaned = cleaned.replace(/\.[^.]+$/, '');
    cleaned = cleaned.replace(/[_-]+/g, ' ');
  }

  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLength).trim() || fallback;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function isValidEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized);
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface DocumentStats {
  words: number;
  chars: number;
  readingMinutes: number;
}

export function getDocumentStats(
  doc: { type?: string; text?: string; content?: unknown[] } | null | undefined,
): DocumentStats {
  if (!doc || typeof doc !== 'object') {
    return { words: 0, chars: 0, readingMinutes: 0 };
  }

  let words = 0;
  let chars = 0;
  let currentBlock = '';

  const flushBlock = () => {
    const trimmed = currentBlock.trim();
    if (trimmed) {
      words += trimmed.split(/\s+/).length;
    }
    currentBlock = '';
  };

  const stack: unknown[] = [doc];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || typeof current !== 'object') continue;

    const node = current as { type?: unknown; text?: unknown; content?: unknown };

    if (node.type === 'hardBreak' || node.type === 'horizontalRule') {
      flushBlock();
      continue;
    }

    if (typeof node.text === 'string') {
      currentBlock += node.text;
      chars += node.text.length;
    }

    if (Array.isArray(node.content)) {
      flushBlock();
      for (let i = node.content.length - 1; i >= 0; i -= 1) {
        stack.push(node.content[i]);
      }
    }
  }

  flushBlock();

  const readingMinutes = words === 0 ? 0 : Math.max(1, Math.ceil(words / 200));
  return { words, chars, readingMinutes };
}
