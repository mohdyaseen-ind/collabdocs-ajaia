import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  formatBytes,
  formatRelativeTime,
  getDocumentStats,
  getInitials,
  isUuid,
  isValidEmail,
  sanitizeDocTitle,
} from '../src/lib/format';

describe('isUuid', () => {
  it('accepts valid lowercase, uppercase, and mixed-case UUIDs', () => {
    expect(isUuid('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
    expect(isUuid('550E8400-E29B-41D4-A716-446655440000')).toBe(true);
    expect(isUuid('a1B2c3D4-e5F6-7890-aBcD-ef1234567890')).toBe(true);
  });

  it('rejects empty, malformed, and non-UUID inputs including SQL injection attempts', () => {
    expect(isUuid('')).toBe(false);
    expect(isUuid('not-a-uuid')).toBe(false);
    expect(isUuid('550e8400e29b41d4a716446655440000')).toBe(false);
    expect(isUuid('550e8400-e29b-41d4-a716-44665544000g')).toBe(false);
    expect(isUuid('550e8400-e29b-41d4-a716-44665544000')).toBe(false);
    expect(isUuid(' 550e8400-e29b-41d4-a716-446655440000 ')).toBe(false);
    expect(isUuid("550e8400-e29b-41d4-a716-446655440000' OR '1'='1")).toBe(false);
    expect(isUuid("'; DROP TABLE documents; --")).toBe(false);
  });
});

describe('sanitizeDocTitle', () => {
  it('trims, collapses whitespace, and falls back when empty', () => {
    expect(sanitizeDocTitle('  Q1   Product\n\tRoadmap  ')).toBe('Q1 Product Roadmap');
    expect(sanitizeDocTitle('   ')).toBe('Untitled Document');
    expect(sanitizeDocTitle('', { fallback: '' })).toBe('');
  });

  it('strips extension and normalizes separators when stripExtension is enabled', () => {
    expect(sanitizeDocTitle('my_project-notes.v2.docx', { stripExtension: true })).toBe(
      'my project notes.v2',
    );
    expect(sanitizeDocTitle('___---.md', { stripExtension: true })).toBe('Untitled Document');
  });

  it('clamps long titles to maxLength and trims trailing whitespace', () => {
    expect(sanitizeDocTitle('alpha beta gamma', { maxLength: 6 })).toBe('alpha');
    expect(sanitizeDocTitle('a'.repeat(150)).length).toBe(120);
  });

  it('strips ASCII control characters including null bytes without breaking whitespace normalization', () => {
    expect(sanitizeDocTitle('Hello\u0000World')).toBe('HelloWorld');
    expect(sanitizeDocTitle('My\u0007 \u001FReport\u007F')).toBe('My Report');
    expect(sanitizeDocTitle('report\u0000.docx', { stripExtension: true })).toBe('report');
    expect(sanitizeDocTitle('\u0000\u0001\u0008\u007F')).toBe('Untitled Document');
  });
});

describe('getDocumentStats', () => {
  it('returns zeroes for null, undefined, and empty documents', () => {
    expect(getDocumentStats(null)).toEqual({ words: 0, chars: 0, readingMinutes: 0 });
    expect(getDocumentStats(undefined)).toEqual({ words: 0, chars: 0, readingMinutes: 0 });
    expect(getDocumentStats({ type: 'doc', content: [{ type: 'paragraph' }] })).toEqual({
      words: 0,
      chars: 0,
      readingMinutes: 0,
    });
  });

  it('counts words, chars, block/break boundaries, and reading minutes', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'One two' },
            { type: 'hardBreak' },
            { type: 'text', text: 'three' },
          ],
        },
        { type: 'horizontalRule' },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: Array.from({ length: 205 }, () => 'word').join(' ') }],
        },
      ],
    };

    const stats = getDocumentStats(doc);
    expect(stats.words).toBe(208);
    expect(stats.chars).toBe('One two'.length + 'three'.length + (205 * 4 + 204));
    expect(stats.readingMinutes).toBe(2);
  });
});

describe('formatRelativeTime', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-15T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('formats invalid, recent, minutes, hours, days, and older dates accurately', () => {
    const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

    expect(formatRelativeTime('not-a-date')).toBe('Unknown');
    expect(formatRelativeTime('2026-06-15T11:59:30Z')).toBe('Just now');
    expect(formatRelativeTime('2026-06-15T11:55:00Z')).toBe(rtf.format(-5, 'minute'));
    expect(formatRelativeTime('2026-06-15T09:00:00Z')).toBe(rtf.format(-3, 'hour'));
    expect(formatRelativeTime('2026-06-13T12:00:00Z')).toBe(rtf.format(-2, 'day'));

    const sameYearIso = '2026-03-01T12:00:00Z';
    expect(formatRelativeTime(sameYearIso)).toBe(
      new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: undefined }).format(
        new Date(sameYearIso).getTime(),
      ),
    );

    const priorYearIso = '2025-03-01T12:00:00Z';
    expect(formatRelativeTime(priorYearIso)).toBe(
      new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(
        new Date(priorYearIso).getTime(),
      ),
    );
  });
});

describe('getInitials', () => {
  it('handles empty, single-word, two-word, and multi-word names', () => {
    expect(getInitials('')).toBe('?');
    expect(getInitials('   ')).toBe('?');
    expect(getInitials('Alice')).toBe('AL');
    expect(getInitials('Alice Chen')).toBe('AC');
    expect(getInitials('  Mohammed   Yaseen  Khan ')).toBe('MK');
  });
});

describe('formatBytes', () => {
  it('formats bytes, kilobytes, and megabytes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(2 * 1024 * 1024)).toBe('2.00 MB');
  });
});

describe('isValidEmail', () => {
  it('accepts valid email addresses including surrounding whitespace and mixed case', () => {
    expect(isValidEmail('alice@ajaia.demo')).toBe(true);
    expect(isValidEmail('  Bob.Patel+work@Example.COM  ')).toBe(true);
  });

  it('rejects empty, incomplete, or whitespace-containing email addresses', () => {
    expect(isValidEmail('')).toBe(false);
    expect(isValidEmail('   ')).toBe(false);
    expect(isValidEmail('alice')).toBe(false);
    expect(isValidEmail('alice@')).toBe(false);
    expect(isValidEmail('@ajaia.demo')).toBe(false);
    expect(isValidEmail('alice@localhost')).toBe(false);
    expect(isValidEmail('alice patel@ajaia.demo')).toBe(false);
  });
});
